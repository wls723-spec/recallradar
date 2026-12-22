// Tavily Search — live web grounding restricted to official recall sources.
// Docs: https://docs.tavily.com/documentation/api-reference/endpoint/search
import type { Candidate, ExtractedFields } from "./types";
import { firstSentence, isOfficialUrl, norm, overlapCount, tokens } from "./text";

export interface TavilyResult {
  title?: string;
  url?: string;
  content?: string;
  score?: number;
  published_date?: string;
}

export interface TavilySearchResult {
  used: boolean;
  ok: boolean;
  query: string;
  results: TavilyResult[];
  candidates: Candidate[];
  ms: number;
  note?: string;
}

export const OFFICIAL_DOMAINS = [
  "cpsc.gov",
  "saferproducts.gov",
  "fda.gov",
  "accessdata.fda.gov",
  "nhtsa.gov",
  "canada.ca",
  "recalls-rappels.canada.ca",
];

const LISTING_RE = /(\/search\b|\/search\?|\/Recall-Products\/|\/Recalls\/?$|\/recalls\/?$|\/Noticias\/|\/zh-CN\/|\/es\/|\/ja\/|\/fr\/|restwebservices|recalls-rappels\.canada\.ca\/(en|fr)\/search)/i;

export function buildTavilyQuery(fields: ExtractedFields): string {
  if (fields.vehicle_make && fields.vehicle_model) {
    return `${fields.vehicle_year} ${fields.vehicle_make} ${fields.vehicle_model} recall`.trim();
  }
  return [fields.brand, fields.product_name, fields.model, "recall"].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
}

export async function tavilySearch(fields: ExtractedFields, maxResults = 5): Promise<TavilySearchResult> {
  const t0 = Date.now();
  const query = buildTavilyQuery(fields);
  const key = process.env.TAVILY_API_KEY || "";
  if (!key) {
    return { used: false, ok: false, query, results: [], candidates: [], ms: 0, note: "TAVILY_API_KEY is not configured" };
  }
  if (!query) {
    return { used: false, ok: false, query, results: [], candidates: [], ms: 0, note: "empty query" };
  }

  let results: TavilyResult[] = [];
  let note: string | undefined;
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        query,
        topic: "general",
        search_depth: "basic",
        max_results: maxResults,
        include_domains: OFFICIAL_DOMAINS,
        include_answer: false,
        include_raw_content: false,
      }),
      signal: AbortSignal.timeout(12000),
      cache: "no-store",
    });
    if (!res.ok) {
      return { used: true, ok: false, query, results: [], candidates: [], ms: Date.now() - t0, note: `Tavily HTTP ${res.status}` };
    }
    const data = (await res.json()) as { results?: TavilyResult[] };
    results = data.results || [];
    note = `${results.length} official-domain results`;
  } catch (e) {
    return {
      used: true,
      ok: false,
      query,
      results: [],
      candidates: [],
      ms: Date.now() - t0,
      note: e instanceof Error ? e.message : "Tavily request failed",
    };
  }

  const brandToks = tokens(fields.brand);
  const prodToks = tokens(fields.product_name).slice(0, 8);
  const codes = [fields.model, fields.lot_code, fields.date_code].filter(Boolean);
  const candidates: Candidate[] = [];

  for (const r of results) {
    const url = r.url || "";
    if (!url || !isOfficialUrl(url, fields.brand)) continue;
    if (LISTING_RE.test(url)) continue; // category / search pages are not recall notices
    const title = (r.title || "").trim();
    const content = (r.content || "").replace(/\s+/g, " ").trim();
    const hay = norm(`${title} ${content}`);
    const brandHit = brandToks.filter((t) => hay.includes(t));
    if (brandToks.length && brandHit.length === 0) continue; // must at least mention the brand

    const { ratio: prodRatio } = overlapCount(prodToks, hay);
    const codeHit = codes.some((c) => c.replace(/[^a-z0-9]/gi, "").length >= 4 && hay.replace(/\s+/g, "").includes(norm(c).replace(/\s+/g, "")));
    const looksLikeRecall = /recall/i.test(`${title} ${url}`);
    let score = 2 + (brandHit.length / Math.max(brandToks.length, 1)) * 2 + prodRatio * 2 + (codeHit ? 2 : 0) + (looksLikeRecall ? 1 : 0);
    if (score < 3.2) continue;

    candidates.push({
      source: "Tavily",
      id: url,
      title: title || url,
      date: (r.published_date || "").slice(0, 10),
      url,
      product: "",
      hazard: "",
      remedy: "",
      remedyOptions: [],
      units: "",
      contact: "",
      lotInfo: "",
      images: [],
      sourceText: `${title}\n${content}`,
      quote: firstSentence(content, 260),
      score: Math.round(score * 100) / 100,
      matchedFields: [...(brandHit.length ? [`brand: ${fields.brand}`] : []), ...(prodRatio > 0 ? [`page words matched: ${Math.round(prodRatio * 100)}%`] : [])],
      facts: [{ label: "Tavily result", value: `relevance ${(r.score ?? 0).toFixed(2)}` }],
    });
  }

  candidates.sort((a, b) => b.score - a.score);
  return { used: true, ok: true, query, results, candidates: candidates.slice(0, 4), ms: Date.now() - t0, note };
}
