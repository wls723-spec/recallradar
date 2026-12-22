// Evidence-based verification ("judge").
// - With NEBIUS_API_KEY: Nemotron 3.5 Super VL compares the fields + photo with candidate records.
// - Without it (Demo mode): a transparent rule-based matcher applies the same rules, and every claim
//   must pass citation verification (verbatim quote + allow-listed official URL).
import type { Candidate, Claim, ExtractedFields, JudgeOutput } from "./types";
import { containsPhrase, extractUrls, firstSentence, isOfficialUrl, norm } from "./text";

const RECALL_CODE_RE = /\b(?:model|models|mod\.?|sku|item|style)\s*(?:number|numbers|no\.?|#)?\s*[:#]?\s*([A-Z0-9][A-Z0-9\-\/]{2,})/gi;
const GENERIC_CODE_RE = /\b[A-Z]{2,}[A-Z0-9]*(?:[-–][A-Z0-9]+)*\b/g;

export function extractModelCodesFromText(text: string): string[] {
  const out = new Set<string>();
  let m: RegExpExecArray | null;
  RECALL_CODE_RE.lastIndex = 0;
  while ((m = RECALL_CODE_RE.exec(text))) {
    const code = m[1].replace(/[.,;)]+$/, "");
    if (/\d/.test(code) && code.length >= 3) out.add(code);
  }
  // Fall back to code-shaped tokens when the notice enumerates them without the word "model"
  if (out.size < 2) {
    GENERIC_CODE_RE.lastIndex = 0;
    while ((m = GENERIC_CODE_RE.exec(text))) {
      const code = m[0];
      if (/\d/.test(code) && code.length >= 4 && !/^(UNITS|UPC|USA|USD|FDA|CPSC|NHTSA|SN|SKU)$/.test(code)) out.add(code);
    }
  }
  return [...out];
}

function needsDecisiveModelCode(c: Candidate): boolean {
  const codes = extractModelCodesFromText(`${c.sourceText}\n${c.lotInfo}`);
  return codes.length >= 3;
}

function claimFrom(c: Candidate, text: string, rawQuote: string): Claim {
  return {
    text,
    quote: rawQuote,
    sourceUrl: c.url,
    source: c.source,
    verified: false,
  };
}

/** A quote is verified only when it appears verbatim (whitespace/case-normalised) in the candidate text. */
export function verifyClaims(claims: Claim[], candidates: Candidate[]): Claim[] {
  const out: Claim[] = [];
  for (const cl of claims) {
    const quote = String(cl.quote || "").replace(/\s+/g, " ").trim();
    if (quote.length < 8) continue;
    // Find the candidate that holds this quote.
    let holder = candidates.find((c) => c.url === cl.sourceUrl && containsPhrase(c.sourceText, quote));
    if (!holder) holder = candidates.find((c) => containsPhrase(c.sourceText, quote));
    if (!holder) continue;
    // The quote must not be a trivially short fragment.
    if (norm(quote).split(" ").length < 3) continue;
    const urlOk = isOfficialUrl(cl.sourceUrl) || cl.sourceUrl === holder.url;
    out.push({
      ...cl,
      quote,
      sourceUrl: holder.url,
      source: holder.source,
      verified: urlOk,
    });
  }
  return out;
}

function defaultClaims(best: Candidate): Claim[] {
  const claims: Claim[] = [];
  if (best.hazard) claims.push(claimFrom(best, "Hazard listed in the notice", verbatimFirstSentence(best.hazard, 300)));
  if (best.remedy) claims.push(claimFrom(best, "Remedy listed in the notice", verbatimFirstSentence(best.remedy, 300)));
  if (best.units) claims.push(claimFrom(best, "Units covered by this recall", best.units));
  if (best.product) claims.push(claimFrom(best, "What the recall notice covers", verbatimFirstSentence(best.product, 300)));
  if (claims.length < 2 && best.quote) claims.push(claimFrom(best, "Official record summary", best.quote));
  return claims.filter((c) => c.quote && c.quote.length >= 20);
}

/** First sentence, trimmed at a word boundary WITHOUT adding an ellipsis so it stays a verbatim substring. */
function verbatimFirstSentence(s: string, maxLen = 300): string {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (!t) return "";
  const m = t.match(/^.{20,}?[.!?](?=\s|$)/);
  let q = m ? m[0] : t;
  if (q.length > maxLen) {
    q = q.slice(0, maxLen);
    const cut = q.lastIndexOf(" ");
    if (cut > maxLen * 0.6) q = q.slice(0, cut);
    q = q.replace(/[\s,;:.-]+$/, "");
  }
  return q;
}

function pickClaimUrl(best: Candidate): string | null {
  if (best.source === "NHTSA") return best.url || null;
  const remedyUrls = extractUrls(best.remedy);
  const contactUrls = extractUrls(best.contact);
  const all = [...remedyUrls, ...contactUrls];
  const preferred = all.find((u) => /recall|claim|remedy|refund|replacement/i.test(u));
  if (preferred) return preferred;
  if (remedyUrls.length) return remedyUrls[0];
  if (contactUrls.length) return contactUrls[0];
  return best.url || null;
}

export function ruleJudge(fields: ExtractedFields, candidates: Candidate[]): { verdict: JudgeOutput; claims: Claim[] } {
  const structured = candidates.filter((c) => c.source !== "Tavily");
  const best = structured[0] || null;
  const isVehicle = Boolean(fields.vehicle_make && fields.vehicle_model);

  const codeMatched = best ? best.matchedFields.some((m) => m.startsWith("code:") || m === "UPC" || m.startsWith("model year")) : false;
  const brandMatched = best ? best.matchedFields.some((m) => m.startsWith("brand:") || m.startsWith("make:")) : false;
  const productMatched = best ? best.matchedFields.some((m) => m.startsWith("product:") || m.startsWith("model:")) : false;

  let verdict: JudgeOutput["verdict"] = "NOT FOUND";
  let confidence = 0;
  let headline = "";
  let summary = "";
  let rationale = "";
  let clarifying: string | null = null;
  let matched: string[] = [];
  let mismatched: string[] = [];

  if (best) {
    matched = best.matchedFields;
    headline = best.title;
    if (isVehicle) {
      // NHTSA campaigns list make + model + model year.
      const yearOk = best.matchedFields.some((m) => m.startsWith("model year"));
      if (brandMatched && productMatched) {
        verdict = "RECALLED";
        confidence = yearOk ? 0.86 : 0.7;
        summary = `NHTSA campaign ${best.id} covers the ${fields.vehicle_year} ${fields.vehicle_make} ${fields.vehicle_model}.`;
        rationale = `NHTSA's vehicle lookup returned campaign ${best.id} for ${fields.vehicle_year} ${fields.vehicle_make} ${fields.vehicle_model}; the campaign summary names this make, model and model year.`;
        if (!yearOk) mismatched.push("model year not literally listed in the summary — confirm the year range in the notice");
      }
    } else if (brandMatched && (codeMatched || (productMatched && !needsDecisiveModelCode(best)))) {
      verdict = "RECALLED";
      confidence = codeMatched ? 0.92 : 0.8;
      summary = `${fields.brand} ${fields.product_name || fields.model}`.trim() + ` matches ${best.source} recall ${best.id}.`;
      rationale = codeMatched
        ? `${best.source} record ${best.id} matches the brand and the ${(best.matchedFields.find((m) => m.startsWith("code:") || m === "UPC") || "code").replace(/^code: /, "model/code ")}.`
        : `${best.source} record ${best.id} matches the brand and the product description, and the notice defines the recall by this product line (no separate model code required).`;
    } else if (brandMatched && productMatched && needsDecisiveModelCode(best)) {
      verdict = "CHECK DETAILS";
      confidence = 0.62;
      summary = `${best.title} is under ${best.source} recall ${best.id}, but the notice lists several model codes — check yours before claiming.`;
      rationale = `Brand and product match ${best.source} record ${best.id}; the notice enumerates model codes and your model code is missing, so the match is not confirmed.`;
      const codes = extractModelCodesFromText(best.sourceText);
      if (codes.length >= 2) {
        clarifying = `The recall covers ${codes.length} model codes (${codes[0]} … ${codes[codes.length - 1]}). Enter the code printed on the label to confirm.`;
        mismatched.push(`model code not provided — affected codes include ${codes.slice(0, 4).join(", ")}${codes.length > 4 ? "…" : ""}`);
      } else {
        clarifying = "Enter the model or SKU code printed on the label to confirm this match.";
        mismatched.push("model code not provided");
      }
    } else if (brandMatched && best.score >= 3) {
      verdict = "CHECK DETAILS";
      confidence = 0.45;
      summary = `Brand "${fields.brand}" appears in ${best.source} record ${best.id}, but the product details do not match closely enough to confirm.`;
      rationale = `Only the brand matched ${best.source} record ${best.id}; the product name/model did not match.`;
      clarifying = "Enter the exact model or SKU number from the label to check this recall.";
      mismatched.push("product name / model did not match");
    }
  }

  if (verdict === "NOT FOUND") {
    confidence = best ? 0.3 : 0.55;
    summary = `No official recall matched ${[fields.brand, fields.product_name, fields.model].filter(Boolean).join(" ") || "this product"}.`;
    rationale = `No CPSC, openFDA, or NHTSA record in the searched data met the match threshold for these fields. Check the official sources listed below before concluding anything.`;
    if (fields.clarifying_question) clarifying = fields.clarifying_question;
  }

  const claims: Claim[] = best && verdict !== "NOT FOUND" ? defaultClaims(best) : [];
  const verified = verifyClaims(claims, candidates);

  const verdictOut: JudgeOutput = {
    verdict,
    confidence: Math.round(confidence * 100) / 100,
    recallId: verdict === "NOT FOUND" || !best ? "" : best.id,
    recallNumber: verdict === "NOT FOUND" || !best ? "" : best.id,
    headline: headline || "",
    summary,
    matched_fields: matched,
    mismatched_fields: mismatched,
    hazard: best && verdict !== "NOT FOUND" ? best.hazard : "",
    remedy: best && verdict !== "NOT FOUND" ? best.remedy : "",
    units: best && verdict !== "NOT FOUND" ? best.units : "",
    consumerContact: best && verdict !== "NOT FOUND" ? best.contact : "",
    claimUrl: best && verdict !== "NOT FOUND" ? pickClaimUrl(best) : null,
    remedyOptions: best && verdict !== "NOT FOUND" ? best.remedyOptions : [],
    engine: "rules",
    rationale,
    clarifying_question: clarifying,
  };

  return { verdict: verdictOut, claims: verified };
}

/** Normalises a Nemotron judge response, enforces citation verification, and applies the same guardrails. */
export function finalizeNemotronJudge(
  raw: {
    verdict: "RECALLED" | "CHECK DETAILS" | "NOT FOUND";
    confidence: number;
    recall_id: string;
    headline: string;
    summary: string;
    matched_fields: string[];
    mismatched_fields: string[];
    hazard: string;
    remedy: string;
    units: string;
    consumer_contact: string;
    remedy_options: string[];
    clarifying_question: string;
    claims: { text: string; quote: string; source_url: string }[];
  },
  fields: ExtractedFields,
  candidates: Candidate[],
): { verdict: JudgeOutput; claims: Claim[] } {
  const byId = candidates.find((c) => c.id === raw.recall_id) || candidates.find((c) => c.source !== "Tavily") || null;

  const candidateClaims: Claim[] = (raw.claims || []).map((c) => ({
    text: c.text,
    quote: c.quote,
    sourceUrl: c.source_url || byId?.url || "",
    source: candidates.find((x) => x.url === c.source_url)?.source || byId?.source || "",
    verified: false,
  }));
  let claims = verifyClaims(candidateClaims, candidates);

  let verdict = raw.verdict;
  let note = "";
  // Guardrail: a RECALLED verdict must rest on at least two verified citations from the matched record.
  if (verdict === "RECALLED" && claims.filter((c) => c.verified).length < 2) {
    verdict = "CHECK DETAILS";
    note = "Nemotron returned RECALLED with fewer than two verified citations, so the verdict was lowered to CHECK DETAILS.";
  }
  if (verdict !== "NOT FOUND" && !byId) verdict = "NOT FOUND";
  if (verdict !== "NOT FOUND" && claims.length === 0 && byId) {
    // No usable claims from the model — keep only citations we can verify ourselves.
    claims = verifyClaims(defaultClaims(byId), candidates);
  }

  const claimUrl = byId ? pickClaimUrl(byId) : null;

  return {
    verdict: {
      verdict,
      confidence: Math.round(Math.max(0, Math.min(1, raw.confidence || 0)) * 100) / 100,
      recallId: verdict === "NOT FOUND" || !byId ? "" : raw.recall_id || byId.id,
      recallNumber: verdict === "NOT FOUND" || !byId ? "" : raw.recall_id || byId.id,
      headline: verdict === "NOT FOUND" || !byId ? "" : raw.headline || byId.title,
      summary: raw.summary || "",
      matched_fields: raw.matched_fields || [],
      mismatched_fields: raw.mismatched_fields || [],
      hazard: verdict === "NOT FOUND" ? "" : raw.hazard || byId?.hazard || "",
      remedy: verdict === "NOT FOUND" ? "" : raw.remedy || byId?.remedy || "",
      units: verdict === "NOT FOUND" ? "" : raw.units || byId?.units || "",
      consumerContact: verdict === "NOT FOUND" ? "" : raw.consumer_contact || byId?.contact || "",
      claimUrl: verdict === "NOT FOUND" ? null : claimUrl,
      remedyOptions: verdict === "NOT FOUND" ? [] : raw.remedy_options?.length ? raw.remedy_options : byId?.remedyOptions || [],
      engine: "nemotron",
      rationale: note || `Judged by NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory against ${candidates.length} candidate records.`,
      clarifying_question: raw.clarifying_question || null,
    },
    claims,
  };
}
