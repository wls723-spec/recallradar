// The RecallRadar agent loop: Extract → Search → Verify → Verdict → Claim Kit.
import fs from "node:fs";
import path from "node:path";
import { cpscIndexMeta, searchCpsc } from "./cpsc";
import { searchOpenFda } from "./openfda";
import { searchNhtsa } from "./nhtsa";
import { tavilySearch } from "./tavily";
import { extractLabelWithNemotron, judgeWithNemotron, nemotronConfig, usageCost } from "./nemotron";
import { finalizeNemotronJudge, ruleJudge } from "./judge";
import { buildClaimKit } from "./claimkit";
import { getSample } from "./samples";
import type {
  Candidate,
  Claim,
  ExtractedFields,
  JudgeOutput,
  ScanDiagnostics,
  ScanEvent,
  ScanResult,
  SourceDiagnostic,
  StepDiagnostic,
} from "./types";
import { EMPTY_FIELDS } from "./types";
import { normalizeUrlKey } from "./text";

export interface ScanRequestPayload {
  sampleId?: string;
  imageDataUrl?: string | null;
  fields?: Partial<ExtractedFields>;
}

const FIELD_KEYS: (keyof ExtractedFields)[] = [
  "brand",
  "product_name",
  "category",
  "model",
  "lot_code",
  "date_code",
  "serial",
  "upc",
  "vehicle_make",
  "vehicle_model",
  "vehicle_year",
];

function normalizePatch(patch?: Partial<ExtractedFields> | null): Partial<ExtractedFields> {
  const out: Partial<ExtractedFields> = {};
  if (!patch) return out;
  for (const k of FIELD_KEYS) {
    const v = patch[k];
    if (typeof v === "string" && v.trim()) {
      (out as Record<string, string>)[k] = v.trim().slice(0, 220);
    }
  }
  return out;
}

function mergeFields(base: ExtractedFields, patch: Partial<ExtractedFields>): ExtractedFields {
  const out: ExtractedFields = { ...base, confidence: { ...(base.confidence || {}) } };
  for (const k of FIELD_KEYS) {
    const v = patch[k];
    if (typeof v === "string" && v.trim()) {
      (out as unknown as Record<string, string>)[k] = v.trim();
      out.confidence[k] = Math.max(out.confidence[k] ?? 0, 1);
    }
  }
  return out;
}

function formatExtractedSummary(f: ExtractedFields): string {
  const parts: string[] = [];
  if (f.vehicle_make || f.vehicle_model) {
    parts.push([f.vehicle_year, f.vehicle_make, f.vehicle_model].filter(Boolean).join(" "));
  } else {
    if (f.brand) parts.push(f.brand);
    if (f.product_name) parts.push(f.product_name);
  }
  if (f.model) parts.push(`model ${f.model}`);
  if (f.lot_code) parts.push(`lot ${f.lot_code}`);
  if (f.date_code) parts.push(`date code ${f.date_code}`);
  if (f.serial) parts.push(`serial ${f.serial}`);
  if (f.upc) parts.push(`UPC ${f.upc}`);
  return parts.join(" · ") || "no fields";
}

function cpscQueryText(f: ExtractedFields): string {
  return [f.brand, f.product_name, f.model && `model ${f.model}`, f.date_code && `date ${f.date_code}`, f.lot_code && `lot ${f.lot_code}`, f.upc && `UPC ${f.upc}`]
    .filter(Boolean)
    .join(" · ");
}

function loadPublicImageAsDataUrl(publicPath: string): string | null {
  try {
    const rel = publicPath.replace(/^\//, "").split("?")[0];
    const abs = path.join(process.cwd(), "public", rel);
    if (!abs.startsWith(path.join(process.cwd(), "public"))) return null;
    const buf = fs.readFileSync(abs);
    const ext = path.extname(abs).toLowerCase();
    const mime = ext === ".png" ? "image/png" : ext === ".webp" ? "image/webp" : ext === ".gif" ? "image/gif" : "image/jpeg";
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export async function runScan(payload: ScanRequestPayload, emit: (ev: ScanEvent) => void): Promise<ScanResult> {
  const started = Date.now();
  const cfg = nemotronConfig();
  const steps: StepDiagnostic[] = [];
  const sourcesQueried: SourceDiagnostic[] = [];
  const sample = payload.sampleId ? getSample(payload.sampleId) : undefined;
  const patch = normalizePatch(payload.fields);

  // ───────────────────────── 1. EXTRACT ─────────────────────────
  emit({
    type: "step",
    step: "extract",
    status: "start",
    detail: sample
      ? `Reading sample: ${sample.title}`
      : payload.imageDataUrl
        ? "Reading the label photo"
        : "Reading the typed label fields",
  });
  const tExtract = Date.now();
  let fields: ExtractedFields = { ...EMPTY_FIELDS };
  let extractor: ScanResult["extracted"]["extractor"] = "user-typed";
  let extractorNote = "";
  let tokensIn = 0;
  let tokensOut = 0;

  if (sample) {
    if (cfg.connected && sample.image) {
      try {
        const img = loadPublicImageAsDataUrl(sample.image);
        const r = await extractLabelWithNemotron(img, `${sample.title}. ${sample.demoNote}`);
        fields = r.fields;
        tokensIn += r.usage.input;
        tokensOut += r.usage.output;
        extractor = "nemotron";
        extractorNote = "Vision extraction by NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory (live).";
      } catch (e) {
        fields = { ...sample.fields, confidence: { ...sample.fields.confidence } };
        extractor = "demo-cached";
        extractorNote = `Nemotron extraction failed (${errMsg(e)}) — used the cached sample reading.`;
      }
    } else {
      fields = { ...sample.fields, confidence: { ...sample.fields.confidence } };
      extractor = "demo-cached";
      extractorNote = "Sample/Demo vision extraction · live API ready once NEBIUS_API_KEY is connected.";
    }
    fields = mergeFields(fields, patch);
  } else if (payload.imageDataUrl) {
    if (cfg.connected) {
      try {
        const hint = [patch.brand, patch.product_name, patch.model].filter(Boolean).join(" ");
        const r = await extractLabelWithNemotron(payload.imageDataUrl, hint);
        tokensIn += r.usage.input;
        tokensOut += r.usage.output;
        fields = mergeFields(r.fields, patch);
        extractor = "nemotron";
        extractorNote = "Vision extraction by NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory (live).";
      } catch (e) {
        fields = mergeFields({ ...EMPTY_FIELDS }, patch);
        extractor = "user-typed";
        extractorNote = `Nemotron extraction failed (${errMsg(e)}) — used the typed fields instead.`;
      }
    } else {
      fields = mergeFields({ ...EMPTY_FIELDS }, patch);
      extractor = "user-typed";
      extractorNote = "Demo mode: photos are not read until NEBIUS_API_KEY is connected — using the label fields you typed.";
    }
  } else {
    fields = mergeFields({ ...EMPTY_FIELDS }, patch);
    extractor = "user-typed";
    extractorNote = "Fields entered by the user.";
  }

  if (!fields.brand && !fields.product_name && !fields.model && !fields.upc && !fields.vehicle_make) {
    throw new Error("No label fields to check. Enter at least a brand, product name, model, or UPC.");
  }

  const extractMs = Date.now() - tExtract;
  const extractSummary = formatExtractedSummary(fields);
  steps.push({ key: "extract", label: "Extract", ms: extractMs, detail: extractSummary, status: "done", meta: { extractor } });
  emit({ type: "step", step: "extract", status: "done", detail: extractSummary, ms: extractMs, meta: { extractor, extractorNote } });

  // ───────────────────────── 2. SEARCH ─────────────────────────
  emit({ type: "step", step: "retrieve", status: "start", detail: "Querying CPSC · openFDA · NHTSA · Tavily in parallel" });
  const tRetrieve = Date.now();
  const tCpsc = Date.now();
  const cpsc = searchCpsc(fields);
  const cpscMs = Date.now() - tCpsc;
  const [fdaFood, fdaDevice, nhtsa, tavily] = await Promise.all([
    searchOpenFda(fields, "food"),
    searchOpenFda(fields, "device"),
    searchNhtsa(fields),
    tavilySearch(fields),
  ]);
  const retrieveMs = Date.now() - tRetrieve;
  const idx = cpscIndexMeta();

  const isVehicleQuery = Boolean(fields.vehicle_make && fields.vehicle_model);
  sourcesQueried.push(
    {
      name: "CPSC · SaferProducts.gov",
      query: cpscQueryText(fields),
      hits: cpsc.hits,
      ms: cpscMs,
      ok: true,
      note: `${idx.count} records (since ${idx.since}) → ${cpsc.hits} match${cpsc.hits === 1 ? "" : "es"}`,
    },
    {
      name: "openFDA · food enforcement",
      query: fdaFood.query || "—",
      hits: fdaFood.hits,
      ms: fdaFood.ms,
      ok: fdaFood.ok,
      note: fdaFood.note,
    },
    {
      name: "openFDA · device enforcement",
      query: fdaDevice.query || "—",
      hits: fdaDevice.hits,
      ms: fdaDevice.ms,
      ok: fdaDevice.ok,
      note: fdaDevice.note,
    },
    {
      name: "NHTSA · recallsByVehicle",
      query: isVehicleQuery ? nhtsa.query : "—",
      hits: nhtsa.hits,
      ms: nhtsa.ms,
      ok: nhtsa.ok,
      note: isVehicleQuery ? nhtsa.note : "skipped — not a vehicle query",
    },
    {
      name: "Tavily Search",
      query: tavily.query || "—",
      hits: tavily.results.length,
      ms: tavily.ms,
      ok: tavily.ok,
      note: tavily.note,
    },
  );

  const structured: Candidate[] = [...cpsc.candidates, ...fdaFood.candidates, ...fdaDevice.candidates, ...nhtsa.candidates].sort(
    (a, b) => b.score - a.score || (a.date < b.date ? 1 : -1),
  );
  const seenUrlKeys = new Set<string>();
  const seenKeys = new Set<string>();
  const merged: Candidate[] = [];
  for (const c of [...structured, ...tavily.candidates]) {
    const key = `${c.source}:${c.id}`;
    const urlKey = normalizeUrlKey(c.url);
    if (seenKeys.has(key) || seenUrlKeys.has(urlKey)) continue;
    seenKeys.add(key);
    seenUrlKeys.add(urlKey);
    merged.push(c);
  }
  const candidates = merged.slice(0, 10);
  const structuredHits = cpsc.hits + fdaFood.hits + fdaDevice.hits + nhtsa.hits;
  const retrieveDetail = `${structuredHits} structured match${structuredHits === 1 ? "" : "es"} · Tavily returned ${tavily.results.length} official page${tavily.results.length === 1 ? "" : "s"}`;
  steps.push({ key: "retrieve", label: "Search", ms: retrieveMs, detail: retrieveDetail, status: "done" });
  emit({
    type: "step",
    step: "retrieve",
    status: "done",
    detail: retrieveDetail,
    ms: retrieveMs,
    meta: { sources: sourcesQueried.map((s) => ({ name: s.name, hits: s.hits, ok: s.ok })) },
  });

  // ───────────────────────── 3. VERIFY ─────────────────────────
  emit({
    type: "step",
    step: "verify",
    status: "start",
    detail: cfg.connected
      ? "NVIDIA Nemotron 3.5 Super VL is comparing the fields and photo with the official records"
      : "Checking field-by-field evidence (rule-based Demo verification)",
  });
  const tVerify = Date.now();
  let verdict: JudgeOutput;
  let claims: Claim[] = [];
  const verifyImage = payload.imageDataUrl || (sample?.image && cfg.connected ? loadPublicImageAsDataUrl(sample.image) : null);

  if (cfg.connected && candidates.length) {
    try {
      const { raw, usage } = await judgeWithNemotron(fields, candidates, verifyImage);
      tokensIn += usage.input;
      tokensOut += usage.output;
      const fin = finalizeNemotronJudge(raw, fields, candidates);
      verdict = fin.verdict;
      claims = fin.claims;
    } catch (e) {
      const fin = ruleJudge(fields, candidates);
      verdict = fin.verdict;
      claims = fin.claims;
      verdict.rationale = `Nemotron verification call failed (${errMsg(e)}) — fell back to rule-based verification. ${verdict.rationale}`;
    }
  } else {
    const fin = ruleJudge(fields, candidates);
    verdict = fin.verdict;
    claims = fin.claims;
  }
  const verifiedClaims = claims.filter((c) => c.verified);
  const verifyMs = Date.now() - tVerify;
  const verifyDetail = `${verifiedClaims.length} verified citation${verifiedClaims.length === 1 ? "" : "s"} · engine: ${verdict.engine === "nemotron" ? "Nemotron 3.5 Super VL" : "rule-based (Demo)"}`;
  steps.push({ key: "verify", label: "Verify", ms: verifyMs, detail: verifyDetail, status: "done" });
  emit({ type: "step", step: "verify", status: "done", detail: verifyDetail, ms: verifyMs, meta: { engine: verdict.engine, verified: verifiedClaims.length } });

  // ───────────────────────── 4. VERDICT ─────────────────────────
  emit({ type: "step", step: "verdict", status: "start", detail: "Writing the verdict" });
  const tVerdict = Date.now();
  const verdictDetail = `${verdict.verdict}${verdict.recallId ? ` · ${verdict.recallId}` : ""} · confidence ${Math.round(verdict.confidence * 100)}%`;
  const verdictMs = Date.now() - tVerdict;
  steps.push({ key: "verdict", label: "Verdict", ms: verdictMs, detail: verdictDetail, status: "done" });
  emit({ type: "step", step: "verdict", status: "done", detail: verdictDetail, ms: verdictMs });

  // ───────────────────────── 5. CLAIM KIT ─────────────────────────
  emit({ type: "step", step: "claim", status: "start", detail: "Building the Claim Kit" });
  const tClaim = Date.now();
  const best = candidates.find((c) => c.source !== "Tavily" && (c.id === verdict.recallId || c.url === verdict.recallId)) || candidates.find((c) => c.source !== "Tavily") || null;
  const claimKit = buildClaimKit(fields, verdict, verdict.verdict === "NOT FOUND" ? null : best, {
    inputKind: sample ? (sample.kind === "photo" ? "sample" : sample.kind) : isVehicleQuery ? "vehicle" : payload.imageDataUrl ? "photo" : "text",
    imageAttached: Boolean(payload.imageDataUrl || sample?.image),
  });
  const claimMs = Date.now() - tClaim;
  const claimDetail =
    verdict.verdict === "NOT FOUND"
      ? `Watchlist reminder (.ics) · ${claimKit.checklist.length}-point re-check note`
      : `Email draft${claimKit.emailTo ? ` → ${claimKit.emailTo}` : ""} · ${claimKit.checklist.length}-item checklist · .ics reminder`;
  steps.push({ key: "claim", label: "Claim Kit", ms: claimMs, detail: claimDetail, status: "done" });
  emit({ type: "step", step: "claim", status: "done", detail: claimDetail, ms: claimMs });

  const diagnostics: ScanDiagnostics = {
    steps,
    sourcesQueried,
    model: { id: cfg.model, host: cfg.host, baseUrl: cfg.baseUrl, mode: cfg.connected ? "live" : "demo" },
    tavily: { used: tavily.used, query: tavily.query, results: tavily.results.length, ms: tavily.ms, ok: tavily.ok },
    tokens: { ...usageCost(tokensIn, tokensOut) },
    totalMs: Date.now() - started,
    checkedAt: new Date().toISOString(),
    cpscIndex: { count: idx.count, since: idx.since, generatedAt: idx.generatedAt },
  };

  const result: ScanResult = {
    id: typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `scan-${Date.now()}`,
    createdAt: new Date().toISOString(),
    input: {
      kind: sample ? "sample" : isVehicleQuery ? "vehicle" : payload.imageDataUrl ? "photo" : "text",
      sampleId: sample?.id,
      title: sample?.title || [fields.brand || fields.vehicle_make, fields.product_name || fields.vehicle_model].filter(Boolean).join(" ") || "Uploaded label",
      blurb: sample?.blurb,
      image: sample?.image || null,
    },
    extracted: { ...fields, extractor, extractorNote },
    candidates,
    verdict,
    citations: claims,
    claimKit,
    diagnostics,
  };

  emit({ type: "result", result });
  return result;
}
