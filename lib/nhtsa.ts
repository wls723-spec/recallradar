// NHTSA vehicle recalls — live, key-free. Docs: https://api.nhtsa.gov/recalls/recallsByVehicle
import type { Candidate, ExtractedFields } from "./types";
import { firstSentence, norm, overlapCount, tokens } from "./text";

interface NhtsaResult {
  Manufacturer?: string;
  NHTSACampaignNumber?: string;
  Component?: string;
  ReportReceivedDate?: string; // DD/MM/YYYY
  Summary?: string;
  Consequence?: string;
  Remedy?: string;
  ModelYear?: string;
  Make?: string;
  Model?: string;
  parkIt?: boolean;
  parkOutSide?: boolean;
  overTheAirUpdate?: boolean;
}

export interface NhtsaSearchResult {
  candidates: Candidate[];
  hits: number;
  query: string;
  ok: boolean;
  ms: number;
  note?: string;
}

function ddmmYYYYtoIso(s?: string): string {
  if (!s) return "";
  const m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return "";
  const [, dd, mm, yyyy] = m;
  return `${yyyy}-${mm.padStart(2, "0")}-${dd.padStart(2, "0")}`;
}

function yearInSummary(summary: string, year: number): boolean {
  if (!year) return false;
  const s = summary || "";
  if (new RegExp(`\\b${year}\\b`).test(s)) return true;
  // Ranges like "2023-2027 F-150", "2025-27 Model Y"
  const re = /\b(20\d{2})\s*[-–]\s*(20\d{2}|\d{2})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const a = parseInt(m[1], 10);
    let b = parseInt(m[2], 10);
    if (m[2].length === 2) b = Math.floor(a / 100) * 100 + b;
    if (year >= a && year <= b) return true;
  }
  return false;
}

export async function searchNhtsa(fields: ExtractedFields, limit = 6): Promise<NhtsaSearchResult> {
  const t0 = Date.now();
  const make = (fields.vehicle_make || "").trim();
  const model = (fields.vehicle_model || "").trim();
  const year = parseInt(fields.vehicle_year || "", 10);
  if (!make || !model) {
    return { candidates: [], hits: 0, query: "", ok: true, ms: 0, note: "not a vehicle query" };
  }
  const query = `${year || ""} ${make} ${model}`.trim();
  const url = `https://api.nhtsa.gov/recalls/recallsByVehicle?make=${encodeURIComponent(make).replace(/%20/g, "%20")}&model=${encodeURIComponent(model).replace(/%20/g, "%20")}&modelYear=${year || ""}`;

  let results: NhtsaResult[] = [];
  let note: string | undefined;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
      next: { revalidate: 1800 },
    });
    if (!res.ok) {
      return { candidates: [], hits: 0, query, ok: false, ms: Date.now() - t0, note: `NHTSA HTTP ${res.status}` };
    }
    const data = (await res.json()) as { Count?: number; results?: NhtsaResult[] };
    results = data.results || [];
    note = `${data.Count ?? results.length} campaigns returned`;
  } catch (e) {
    return {
      candidates: [],
      hits: 0,
      query,
      ok: false,
      ms: Date.now() - t0,
      note: e instanceof Error ? e.message : "NHTSA request failed",
    };
  }

  const makeToks = tokens(make);
  const modelToks = tokens(model.replace(/[-_]/g, " "));
  const out: Candidate[] = [];

  for (const r of results) {
    const summary = r.Summary || "";
    const hay = norm(`${r.Manufacturer || ""} ${summary} ${r.Component || ""}`);
    const makeHit = makeToks.some((t) => hay.includes(t));
    const { ratio: modelRatio } = overlapCount(modelToks, hay);
    const yearHit = yearInSummary(summary, year);
    if (!makeHit && modelRatio < 0.6) continue;
    if (modelToks.length && modelRatio < 0.6) continue;

    let score = 2 + modelRatio * 3 + (makeHit ? 1.5 : 0) + (yearHit ? 2 : 0) + (r.parkIt ? 0.4 : 0);
    const iso = ddmmYYYYtoIso(r.ReportReceivedDate);
    const campaign = r.NHTSACampaignNumber || "";
    const matchedFields: string[] = [`make: ${make}`, `model: ${model}`];
    if (yearHit) matchedFields.push(`model year: ${year}`);

    const sourceText = [
      `${r.Manufacturer || ""} — ${r.Component || ""} — campaign ${campaign}`,
      `Summary: ${summary}`,
      `Consequence: ${r.Consequence || ""}`,
      `Remedy: ${r.Remedy || ""}`,
    ].join("\n");

    out.push({
      source: "NHTSA",
      id: campaign,
      title: `${r.Manufacturer || "Manufacturer"} — ${r.Component || "Recall"} (${campaign})`,
      date: iso,
      url: `https://www.nhtsa.gov/recalls?nhtsaId=${encodeURIComponent(campaign)}`,
      product: summary,
      hazard: r.Consequence || "",
      remedy: r.Remedy || "",
      remedyOptions: [],
      units: "",
      contact: (r.Remedy || "").match(/(?:Owners may contact|contact)[^.]{0,120}/i)?.[0] || "",
      lotInfo: `Affected vehicles: ${(summary.match(/is recalling certain ([^.]+)/i)?.[1] || "").trim().slice(0, 220)}`,
      images: [],
      sourceText,
      quote: firstSentence(r.Consequence || summary, 280),
      score: Math.round(score * 100) / 100,
      matchedFields,
      facts: [
        { label: "Campaign", value: campaign },
        r.Component ? { label: "Component", value: r.Component } : null,
        r.parkIt ? { label: "Do not drive", value: "Park it — NHTSA says do not drive" } : null,
      ].filter(Boolean) as { label: string; value: string }[],
    });
  }

  out.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
  return { candidates: out.slice(0, limit), hits: out.length, query, ok: true, ms: Date.now() - t0, note };
}
