// openFDA enforcement (recall) lookups — live, key-free.
// Docs: https://open.fda.gov/apis/food/enforcement/  ·  https://open.fda.gov/apis/device/enforcement/
import type { Candidate, ExtractedFields } from "./types";
import { codeTokens, firstSentence, norm, overlapCount, textHasToken, tokens } from "./text";

type FdaCategory = "food" | "device";

interface FdaResult {
  recall_number?: string;
  recalling_firm?: string;
  product_description?: string;
  reason_for_recall?: string;
  classification?: string;
  status?: string;
  report_date?: string;
  recall_initiation_date?: string;
  center_classification_date?: string;
  code_info?: string;
  product_quantity?: string;
  distribution_pattern?: string;
  city?: string;
  state?: string;
  country?: string;
  event_id?: string;
  voluntary_mandated?: string;
}

export interface OpenFdaSearchResult {
  candidates: Candidate[];
  hits: number;
  query: string;
  ok: boolean;
  ms: number;
  note?: string;
}

function sanitizeTerm(s: string): string {
  return String(s || "")
    .replace(/["\\()]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
}

export function buildOpenFdaQuery(fields: ExtractedFields): string {
  const brand = sanitizeTerm(fields.brand);
  const ptoks = tokens(fields.product_name)
    .filter((t) => !/^\d+$/.test(t) || t.length >= 3)
    .sort((a, b) => b.length - a.length)
    .slice(0, 2);
  const parts: string[] = [];
  if (brand) parts.push(`recalling_firm:"${brand}"`);
  if (ptoks.length === 2) parts.push(`(product_description:${ptoks[0]} AND product_description:${ptoks[1]})`);
  else if (ptoks.length === 1) parts.push(`product_description:${ptoks[0]}`);
  if (!parts.length) return "";
  return parts.join(" OR ");
}

function toIso(yyyymmdd?: string): string {
  if (!yyyymmdd || yyyymmdd.length !== 8) return "";
  return `${yyyymmdd.slice(0, 4)}-${yyyymmdd.slice(4, 6)}-${yyyymmdd.slice(6, 8)}`;
}

export async function searchOpenFda(fields: ExtractedFields, category: FdaCategory, limit = 5): Promise<OpenFdaSearchResult> {
  const t0 = Date.now();
  const query = buildOpenFdaQuery(fields);
  if (!query) return { candidates: [], hits: 0, query: "", ok: true, ms: 0, note: "no query terms" };

  const url =
    `https://api.fda.gov/${category}/enforcement.json?search=${encodeURIComponent(query)}` +
    `&limit=${limit}&sort=report_date:desc`;

  let results: FdaResult[] = [];
  let note: string | undefined;
  try {
    const res = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
      next: { revalidate: 1800 },
    });
    if (res.status === 404) {
      // openFDA answers 404 NOT FOUND when no records match.
      return { candidates: [], hits: 0, query, ok: true, ms: Date.now() - t0, note: "0 matching records (openFDA 404)" };
    }
    if (!res.ok) {
      return { candidates: [], hits: 0, query, ok: false, ms: Date.now() - t0, note: `openFDA HTTP ${res.status}` };
    }
    const data = (await res.json()) as { results?: FdaResult[]; meta?: { results?: { total?: number } } };
    results = data.results || [];
    note = `${data.meta?.results?.total ?? results.length} matching records`;
  } catch (e) {
    return {
      candidates: [],
      hits: 0,
      query,
      ok: false,
      ms: Date.now() - t0,
      note: e instanceof Error ? e.message : "openFDA request failed",
    };
  }

  const brandToks = tokens(fields.brand);
  const prodToks = [...tokens(fields.product_name), ...tokens(fields.category)].slice(0, 12);
  const codes = [...codeTokens(fields.lot_code), ...codeTokens(fields.date_code), ...codeTokens(fields.model)];
  const upc = (fields.upc || "").replace(/\D/g, "");
  const now = Date.now();

  const candidates: Candidate[] = [];
  for (const r of results) {
    const text = [
      r.recalling_firm,
      r.product_description,
      r.reason_for_recall,
      r.code_info,
      r.distribution_pattern,
      r.classification,
      r.status,
    ]
      .filter(Boolean)
      .join(" ");
    const hay = norm(text);

    let brandFrac = 0;
    const brandMatched: string[] = [];
    if (brandToks.length) {
      for (const t of brandToks) if (textHasToken(hay, t)) brandMatched.push(t);
      brandFrac = brandMatched.length / brandToks.length;
    }
    const { matched: prodMatched, ratio: prodRatio } = overlapCount(prodToks, hay);
    const codeHits = codes.filter((c) => text.toUpperCase().includes(c.toUpperCase()) || text.toUpperCase().replace(/\s+/g, "").includes(c.replace(/[-\/]/g, "").toUpperCase()));
    const upcHit = upc.length >= 8 && text.replace(/\D/g, "").includes(upc);

    // Relevance gate — without a brand or a code/UPC match the record is just noise.
    if (brandFrac < 0.5 && !upcHit && codeHits.length === 0) continue;
    if (brandToks.length && brandFrac < 0.5) continue;

    let score = brandFrac * 4 + prodRatio * 3.2;
    if (codeHits.length) score += 4 + Math.min(codeHits.length - 1, 3) * 1.2;
    if (upcHit) score += 6;
    const dateIso = toIso(r.report_date);
    if (dateIso) {
      const age = now - new Date(`${dateIso}T12:00:00Z`).getTime();
      if (age >= 0 && age < 120 * 86_400_000) score += 0.35;
    }
    if (score < 2.2) continue;

    const matchedFields: string[] = [];
    if (brandMatched.length) matchedFields.push(`brand: ${fields.brand}`);
    if (codeHits.length) matchedFields.push(`code: ${codeHits.join(", ")}`);
    if (upcHit) matchedFields.push("UPC");
    if (prodMatched.length) matchedFields.push(`product: ${prodMatched.slice(0, 4).join(" ")}`);

    const recallNumber = r.recall_number || "";
    const product = (r.product_description || "").replace(/\s+/g, " ").trim();
    const hazard = `${r.reason_for_recall || "Recall"} — FDA ${r.classification || "enforcement"} recall`.trim();
    const remedy = `Contact the recalling firm: ${r.recalling_firm || ""}${r.city ? `, ${r.city}` : ""}${r.state ? `, ${r.state}` : ""} (FDA enforcement report).`;
    const sourceText = [
      r.recalling_firm ? `${r.recalling_firm} — ${product}` : product,
      `Hazard: ${hazard}`,
      `Remedy: ${remedy}`,
      r.code_info ? `Lot / code info: ${r.code_info}` : "",
      r.product_quantity ? `Quantity: ${r.product_quantity}` : "",
      r.distribution_pattern ? `Distribution: ${r.distribution_pattern}` : "",
      r.status ? `Status: ${r.status}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const apiUrl = `https://api.fda.gov/${category}/enforcement.json?search=recall_number:%22${encodeURIComponent(recallNumber)}%22`;

    candidates.push({
      source: category === "food" ? "openFDA-food" : "openFDA-device",
      id: recallNumber,
      title: `${r.recalling_firm || "Recalling firm"} — ${product.slice(0, 110)}`,
      date: dateIso,
      url: apiUrl,
      product,
      hazard,
      remedy,
      remedyOptions: [],
      units: r.product_quantity || "",
      contact: [r.recalling_firm, [r.city, r.state].filter(Boolean).join(", ")].filter(Boolean).join(" — "),
      lotInfo: r.code_info || "",
      images: [],
      sourceText,
      quote: firstSentence(r.reason_for_recall || product, 280),
      score: Math.round(score * 100) / 100,
      matchedFields,
      facts: [
        r.classification ? { label: "FDA class", value: r.classification } : null,
        r.status ? { label: "Status", value: r.status } : null,
        r.recall_initiation_date ? { label: "Initiated", value: toIso(r.recall_initiation_date) } : null,
        r.distribution_pattern ? { label: "Distribution", value: r.distribution_pattern } : null,
      ].filter(Boolean) as { label: string; value: string }[],
    });
  }

  candidates.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
  return { candidates: candidates.slice(0, limit), hits: candidates.length, query, ok: true, ms: Date.now() - t0, note };
}
