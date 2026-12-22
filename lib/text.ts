// Small text utilities shared by retrieval, matching and citation verification.

export const STOPWORDS = new Set([
  "the","and","for","with","from","that","this","these","those","are","was","were","has","have","had","been","being",
  "its","their","his","her","our","your","into","onto","over","under","about","more","most","less","than","then",
  "due","risk","risks","serious","injury","injuries","death","hazard","hazards","safety","recall","recalls","recalled",
  "series","model","models","number","numbers","product","products","item","items","unit","units","sold","sell","selling",
  "consumer","consumers","should","must","contact","free","charge","information","online","click","page","www","com",
  "org","inc","llc","corp","ltd","company","limited","co","gmbh","usa","us","new","any","all","can","may","not","but",
  "who","what","when","which","where","will","would","could","also","other","only","such","after","before","between",
  "through","during","each","both","same","very","just","out","off","own","too","via","per","one","two","three",
  "pack","packaging","sold","retail","retailers","stores","store","according","notice","warranty","replacement","refund",
  "repair","contact","toll","email","monday","friday","eastern","time","hours","please","visit","purchased","made",
]);

export function norm(s: unknown): string {
  return String(s ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function tokens(s: unknown, minLen = 2): string[] {
  if (!s) return [];
  return norm(s)
    .split(" ")
    .filter((t) => t.length >= minLen && !STOPWORDS.has(t));
}

/** Distinctive codes: things with digits (DWA11080, 424, HAL-PBK-0060, 600W, MK6201, 5060925298123). */
export function codeTokens(s: unknown): string[] {
  const raw = String(s ?? "").toUpperCase();
  const parts = raw.match(/[A-Z0-9][A-Z0-9\-\/]{1,}/g) || [];
  const out = new Set<string>();
  for (const p of parts) {
    const clean = p.replace(/^[-\/]+|[-\/]+$/g, "");
    if (!/\d/.test(clean)) continue;
    if (clean.length < 2) continue;
    out.add(clean);
    // "HAL-PBK-0060" → also index the compact form "HALPBK0060"
    const compact = clean.replace(/[-\/]/g, "");
    if (compact.length >= 4) out.add(compact);
  }
  return [...out];
}

export function containsPhrase(haystack: string, needle: string): boolean {
  const h = norm(haystack);
  const n = norm(needle);
  if (!n) return false;
  return h.includes(n);
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}

/** Does the text contain the token as a word, a simple plural/prefix variant, or a close OCR-ish alternative? */
export function textHasToken(haystackNorm: string, token: string): boolean {
  if (!token) return false;
  if (haystackNorm === token) return true;
  const words = haystackNorm.split(" ");
  for (const w of words) {
    if (w === token) return true;
    // prefix match handles plurals: blender ↔ blenders, battery ↔ batteries? (no) — safe for len ≥ 4
    if (
      token.length >= 4 &&
      w.length >= 4 &&
      Math.abs(w.length - token.length) <= 4 &&
      (w.startsWith(token) || token.startsWith(w))
    ) {
      // guard against short-stem collisions like "ford" inside "stanford" (prefix only, not substring)
      return true;
    }
    if (token.length >= 6 && Math.abs(w.length - token.length) <= 1 && levenshtein(w, token) <= 1) return true;
  }
  return false;
}

export function overlapCount(toks: string[], haystackNorm: string): { matched: string[]; ratio: number } {
  const uniq = [...new Set(toks)];
  if (!uniq.length) return { matched: [], ratio: 0 };
  const matched = uniq.filter((t) => textHasToken(haystackNorm, t));
  return { matched, ratio: matched.length / uniq.length };
}

export function extractEmails(s: string): string[] {
  return [...new Set(String(s || "").match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) || [])];
}

export function extractUrls(s: string): string[] {
  // Strip e-mail addresses first so their domain parts are never mistaken for links.
  const raw = String(s || "")
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, " ")
    .replace(/\bemail\s+at\s+/gi, " ");
  const urls = raw.match(/(?:https?:\/\/)?(?:www\.)?[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)+(?:\/[^\s,;()"']*)?/gi) || [];
  const out: string[] = [];
  for (const u of urls) {
    const cleaned = u.replace(/[.,;:)]+$/, "");
    if (!/\.(com|org|net|gov|edu|re|co|us|ca|uk|de|io|ai)(\/|$)/i.test(cleaned) && !/^https?:\/\//i.test(cleaned)) continue;
    if (/@/.test(cleaned)) continue;
    out.push(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
  }
  return [...new Set(out)];
}

export function extractPhones(s: string): string[] {
  const m = String(s || "").match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}/g) || [];
  return [...new Set(m.map((x) => x.trim()))];
}

export function fmtDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso.length <= 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}

/** URL used to de-duplicate the same official page reached through different paths/queries. */
export function normalizeUrlKey(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "").toLowerCase()}`;
  } catch {
    return String(url || "").toLowerCase();
  }
}

/** Official-source allowlist used to decide whether a URL may be cited. */
export function isOfficialUrl(url: string, brand = ""): boolean {
  const h = hostOf(url).toLowerCase();
  if (!h) return false;
  const official = [
    "cpsc.gov",
    "saferproducts.gov",
    "fda.gov",
    "accessdata.fda.gov",
    "api.fda.gov",
    "nhtsa.gov",
    "canada.ca",
    "healthcanada.gc.ca",
    "recalls-rappels.canada.ca",
  ];
  if (official.some((d) => h === d || h.endsWith("." + d))) return true;
  const b = norm(brand).replace(/\s+/g, "");
  if (b.length >= 4 && h.replace(/[^a-z0-9]/g, "").includes(b)) return true;
  return false;
}

export function firstSentence(s: string, maxLen = 320): string {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const m = t.match(/^.{20,}?[.!?](?=\s|$)/);
  const out = m ? m[0] : t;
  return out.length > maxLen ? out.slice(0, maxLen - 1).trimEnd() + "…" : out;
}
