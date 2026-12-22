// CPSC recall retrieval against the bundled SaferProducts.gov snapshot (see scripts/build-data.mjs).
import indexJson from "@/data/cpsc-index.json";
import type { Candidate, ExtractedFields } from "./types";
import { codeTokens, firstSentence, norm, overlapCount, textHasToken, tokens } from "./text";

export interface CpscRecord {
  n: string;
  d: string;
  t: string;
  u: string;
  desc: string;
  products: { name: string; model: string; type: string; units: string }[];
  models: string[];
  upc: string[];
  hazard: string;
  remedy: string;
  remedyOptions: string[];
  units: string;
  contact: string;
  images: { url: string; caption: string }[];
  injuries: string;
  mfr: string[];
  retailer: string[];
}

export interface CpscIndex {
  generatedAt: string;
  source: string;
  sourceUrl: string;
  since: string;
  count: number;
  records: CpscRecord[];
}

const INDEX = indexJson as unknown as CpscIndex;

export function cpscIndexMeta() {
  return { count: INDEX.count, since: INDEX.since, generatedAt: INDEX.generatedAt, sourceUrl: INDEX.sourceUrl };
}

interface Prepared {
  rec: CpscRecord;
  hay: string;
  raw: string;
  compact: string;
}

let prepared: Prepared[] | null = null;
function getPrepared(): Prepared[] {
  if (prepared) return prepared;
  prepared = INDEX.records.map((rec) => {
    const parts = [
      rec.t,
      ...rec.products.map((p) => `${p.name} ${p.type}`),
      rec.desc,
      rec.hazard,
      rec.remedy,
      rec.injuries,
      ...rec.mfr,
      ...rec.retailer,
    ];
    const raw = parts.join(" ").toUpperCase();
    return { rec, hay: norm(parts.join(" ")), raw, compact: raw.replace(/\s+/g, "") };
  });
  return prepared;
}

const DAY = 86_400_000;

export function searchCpsc(fields: ExtractedFields, limit = 6): { candidates: Candidate[]; hits: number } {
  const brandToks = tokens(fields.brand);
  const prodToks = [...tokens(fields.product_name), ...tokens(fields.category)].slice(0, 12);
  const codes = [
    ...codeTokens(fields.model),
    ...codeTokens(fields.date_code),
    ...codeTokens(fields.lot_code),
    ...codeTokens(fields.serial),
  ];
  const upc = (fields.upc || "").replace(/\D/g, "");
  const hasQuery = brandToks.length > 0 || prodToks.length > 0 || codes.length > 0 || upc.length >= 8;
  if (!hasQuery) return { candidates: [], hits: 0 };

  const now = Date.now();
  const out: Candidate[] = [];

  for (const p of getPrepared()) {
    const { rec, hay, raw, compact } = p;

    // Brand
    let brandFrac = 0;
    let brandMatched: string[] = [];
    if (brandToks.length) {
      brandMatched = brandToks.filter((t) => textHasToken(hay, t));
      brandFrac = brandMatched.length / brandToks.length;
    }

    // Product / category words
    const { matched: prodMatched, ratio: prodRatio } = overlapCount(prodToks, hay);

    // Model / lot / date / serial codes
    const codeHits: string[] = [];
    for (const c of codes) {
      const cc = c.replace(/[-\/]/g, "");
      const upper = c.toUpperCase();
      if (raw.includes(upper) || (cc.length >= 4 && compact.includes(cc))) codeHits.push(c);
    }

    // UPC
    const upcHit = upc.length >= 8 && raw.replace(/[^0-9]/g, "").includes(upc);

    // Hard gate: some real evidence must exist.
    const strongEvidence = brandFrac >= 0.5 || codeHits.length > 0 || upcHit || (prodToks.length >= 2 && prodRatio >= 0.6);
    if (!strongEvidence) continue;

    let score = 0;
    score += brandFrac * 4;
    if (brandToks.length && brandFrac === 0) score -= 2.5; // strong-model hit for a different brand is suspicious
    score += prodRatio * 3.2;
    if (codeHits.length) score += 4 + Math.min(codeHits.length - 1, 3) * 1.2;
    if (upcHit) score += 6;
    // Recency nudge (recent recalls are more likely the one a news-worthy label refers to)
    const age = rec.d ? now - new Date(`${rec.d}T12:00:00Z`).getTime() : Infinity;
    if (age >= 0 && age < 120 * DAY) score += 0.35;

    if (score < 2.2) continue;

    const matchedFields: string[] = [];
    if (brandMatched.length) matchedFields.push(`brand: ${fields.brand || brandMatched.join(" ")}`);
    if (codeHits.length) {
      matchedFields.push(`code: ${codeHits.join(", ")}`);
    }
    if (upcHit) matchedFields.push("UPC");
    if (prodMatched.length) matchedFields.push(`product: ${prodMatched.slice(0, 4).join(" ")}`);

    const sourceText = [
      rec.t,
      ...rec.products.map((pr) => pr.name),
      rec.desc,
      rec.units ? `Units: ${rec.units}` : "",
      rec.hazard ? `Hazard: ${rec.hazard}` : "",
      rec.remedy ? `Remedy: ${rec.remedy}` : "",
      rec.injuries ? `Injuries: ${rec.injuries}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    out.push({
      source: "CPSC",
      id: rec.n,
      title: rec.t,
      date: rec.d,
      url: rec.u,
      product: rec.products.map((pr) => pr.name).filter(Boolean).join("; "),
      hazard: rec.hazard,
      remedy: rec.remedy,
      remedyOptions: rec.remedyOptions,
      units: rec.units,
      contact: rec.contact,
      lotInfo: [rec.models.length ? `Models: ${rec.models.join(", ")}` : "", rec.upc.length ? `UPC: ${rec.upc.join(", ")}` : ""]
        .filter(Boolean)
        .join(" · "),
      images: rec.images.map((i) => i.url),
      sourceText,
      quote: firstSentence(rec.hazard || rec.desc, 300),
      score: Math.round(score * 100) / 100,
      matchedFields,
      facts: [
        rec.mfr.length ? { label: "Manufacturer", value: rec.mfr.join("; ") } : null,
        rec.retailer.length ? { label: "Sold by", value: rec.retailer.join("; ").slice(0, 220) } : null,
      ].filter(Boolean) as { label: string; value: string }[],
    });
  }

  out.sort((a, b) => b.score - a.score || (a.date < b.date ? 1 : -1));
  return { candidates: out.slice(0, limit), hits: out.length };
}
