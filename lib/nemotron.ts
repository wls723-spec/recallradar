// NVIDIA Nemotron 3.5 Super VL on Nebius Token Factory — OpenAI-compatible client.
//
// Model : nvidia/Nemotron-3.5-Super-VL  (121B, A12B active, FP4/BF16, 1,024K context, Text/Image/Video → Text)
// Host  : Nebius Token Factory public inference API (called directly, no third-party router)
// Base  : https://api.tokenfactory.nebius.com/v1  (override with NEBIUS_API_BASE_URL)
//
// When NEBIUS_API_KEY is not set the app runs in Demo mode (cached sample extraction + rule-based
// verification). Setting the key switches extraction and judging to live Nemotron calls — no code change.

import type { Candidate, ExtractedFields } from "./types";
import { EMPTY_FIELDS } from "./types";

export const NEMOTRON_MODEL_ID = "nvidia/Nemotron-3.5-Super-VL";
export const NEMOTRON_HOST = "Nebius Token Factory";
export const DEFAULT_NEBIUS_BASE_URL = "https://api.tokenfactory.nebius.com/v1";

export function nemotronConfig() {
  const baseUrl = (process.env.NEBIUS_API_BASE_URL || DEFAULT_NEBIUS_BASE_URL).replace(/\/+$/, "");
  return {
    connected: Boolean(process.env.NEBIUS_API_KEY),
    model: NEMOTRON_MODEL_ID,
    host: NEMOTRON_HOST,
    baseUrl,
  };
}

export interface NemotronUsage {
  input: number;
  output: number;
  costUsd: number;
}

const PRICE_IN_PER_M = 0.3;
const PRICE_OUT_PER_M = 0.9;

export function usageCost(input: number, output: number): NemotronUsage {
  const costUsd = (input / 1_000_000) * PRICE_IN_PER_M + (output / 1_000_000) * PRICE_OUT_PER_M;
  return { input, output, costUsd: Math.round(costUsd * 1e6) / 1e6 };
}

interface ChatUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
}

interface ChatResponse {
  choices?: { message?: { content?: string | { type?: string; text?: string }[] } }[];
  usage?: ChatUsage;
}

async function chatCompletion(body: Record<string, unknown>, timeoutMs = 30000): Promise<{ content: string; usage: ChatUsage }> {
  const key = process.env.NEBIUS_API_KEY;
  const { baseUrl } = nemotronConfig();
  if (!key) throw new Error("NEBIUS_API_KEY is not set");

  let lastError: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
      });
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`Nebius Token Factory HTTP ${res.status}`);
        await new Promise((r) => setTimeout(r, 900 * (attempt + 1)));
        continue;
      }
      if (!res.ok) {
        const text = await res.text().catch(() => "");
        throw new Error(`Nebius Token Factory HTTP ${res.status}: ${text.slice(0, 200)}`);
      }
      const data = (await res.json()) as ChatResponse;
      const raw = data.choices?.[0]?.message?.content;
      const content = Array.isArray(raw) ? raw.map((p) => p.text || "").join("") : raw || "";
      return { content, usage: data.usage || {} };
    } catch (e) {
      lastError = e;
      if (attempt === 0 && e instanceof Error && /timeout|abort/i.test(e.message)) continue;
      if (attempt === 1) break;
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Nebius Token Factory request failed");
}

function stripJsonFence(s: string): string {
  const t = String(s || "").trim();
  const fence = t.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  if (fence) return fence[1];
  const start = t.indexOf("{");
  const end = t.lastIndexOf("}");
  if (start >= 0 && end > start) return t.slice(start, end + 1);
  return t;
}

const EXTRACT_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "brand",
    "product_name",
    "category",
    "model",
    "lot_code",
    "date_code",
    "serial",
    "upc",
    "label_language",
    "confidence",
    "clarifying_question",
  ],
  properties: {
    brand: { type: "string" },
    product_name: { type: "string" },
    category: { type: "string" },
    model: { type: "string" },
    lot_code: { type: "string" },
    date_code: { type: "string" },
    serial: { type: "string" },
    upc: { type: "string" },
    label_language: { type: "string" },
    confidence: {
      type: "object",
      additionalProperties: false,
      required: ["brand", "product_name", "model", "lot_code", "date_code", "serial", "upc"],
      properties: {
        brand: { type: "number" },
        product_name: { type: "number" },
        model: { type: "number" },
        lot_code: { type: "number" },
        date_code: { type: "number" },
        serial: { type: "number" },
        upc: { type: "number" },
      },
    },
    clarifying_question: { type: "string" },
  },
};

export interface NemotronExtractResult {
  fields: ExtractedFields;
  usage: NemotronUsage;
}

export async function extractLabelWithNemotron(imageDataUrl: string | null, hintText: string): Promise<NemotronExtractResult> {
  const system = [
    "You are the label-reading step of RecallRadar, a consumer-safety agent.",
    "Read the product label, nameplate, box, or package in the image and extract ONLY what is visible.",
    "Never guess a model, lot/date code, serial, or UPC that you cannot see — leave it as an empty string and set its confidence below 0.4.",
    "Prefer the exact strings printed on the product: brand, product name, model/SKU number, lot code, date code, serial, UPC.",
    "If a decisive field is missing, write one short clarifying_question (max 20 words); otherwise leave it empty.",
    "Return JSON only following the schema.",
  ].join(" ");

  const userParts: Record<string, unknown>[] = [
    {
      type: "text",
      text: `Extract the label fields.${hintText ? ` The user added: "${hintText}".` : ""}`,
    },
  ];
  if (imageDataUrl && /^data:image\//i.test(imageDataUrl)) {
    userParts.push({ type: "image_url", image_url: { url: imageDataUrl } });
  }

  const body = {
    model: NEMOTRON_MODEL_ID,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userParts },
    ],
    temperature: 0.1,
    max_tokens: 1500,
    // Nemotron 3.5 Super VL is a reasoning model: its hidden reasoning tokens count toward
    // max_tokens and can consume the whole budget before the JSON starts (finish_reason=length,
    // empty content). This step only reads a label, so turn thinking off for a fast, complete JSON.
    chat_template_kwargs: { enable_thinking: false },
    response_format: {
      type: "json_schema",
      json_schema: { name: "label_extraction", strict: true, schema: EXTRACT_SCHEMA },
    },
  };

  const { content, usage } = await chatCompletion(body, 30000);
  const parsed = JSON.parse(stripJsonFence(content)) as Record<string, unknown>;
  const conf = (parsed.confidence || {}) as Record<string, unknown>;
  const str = (k: string) => (typeof parsed[k] === "string" ? (parsed[k] as string).trim() : "");
  const num = (k: string) => (typeof conf[k] === "number" ? (conf[k] as number) : 0);

  const fields: ExtractedFields = {
    ...EMPTY_FIELDS,
    brand: str("brand"),
    product_name: str("product_name"),
    category: str("category"),
    model: str("model"),
    lot_code: str("lot_code"),
    date_code: str("date_code"),
    serial: str("serial"),
    upc: str("upc"),
    confidence: {
      brand: num("brand"),
      product_name: num("product_name"),
      model: num("model"),
      lot_code: num("lot_code"),
      date_code: num("date_code"),
      serial: num("serial"),
      upc: num("upc"),
    },
    clarifying_question: str("clarifying_question") || null,
  };
  return { fields, usage: usageCost(usage.prompt_tokens || 0, usage.completion_tokens || 0) };
}

const JUDGE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "verdict",
    "confidence",
    "recall_id",
    "headline",
    "summary",
    "matched_fields",
    "mismatched_fields",
    "hazard",
    "remedy",
    "units",
    "consumer_contact",
    "remedy_options",
    "clarifying_question",
    "claims",
  ],
  properties: {
    verdict: { type: "string", enum: ["RECALLED", "CHECK DETAILS", "NOT FOUND"] },
    confidence: { type: "number" },
    recall_id: { type: "string" },
    headline: { type: "string" },
    summary: { type: "string" },
    matched_fields: { type: "array", items: { type: "string" } },
    mismatched_fields: { type: "array", items: { type: "string" } },
    hazard: { type: "string" },
    remedy: { type: "string" },
    units: { type: "string" },
    consumer_contact: { type: "string" },
    remedy_options: { type: "array", items: { type: "string" } },
    clarifying_question: { type: "string" },
    claims: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["text", "quote", "source_url"],
        properties: {
          text: { type: "string" },
          quote: { type: "string" },
          source_url: { type: "string" },
        },
      },
    },
  },
};

export interface NemotronJudgeResult {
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
  };
  usage: NemotronUsage;
}

export async function judgeWithNemotron(
  fields: ExtractedFields,
  candidates: Candidate[],
  imageDataUrl: string | null,
): Promise<NemotronJudgeResult> {
  const system = [
    "You are the verification step of RecallRadar, a consumer-safety agent that checks whether a product is under an official recall.",
    "Compare the extracted product fields (and the photo, if present) with the candidate recall records.",
    "Rules:",
    "1. verdict = RECALLED only when the brand AND a model/lot/date/serial/UPC code match, or the brand and product match strongly enough that no model code is needed.",
    "2. If the brand and product match but a decisive code is missing or ambiguous, verdict = CHECK DETAILS and ask one clarifying_question.",
    "3. Otherwise verdict = NOT FOUND.",
    "4. Every claim MUST carry a verbatim quote copied from the candidate record text and its official source_url. Never write a claim without a quote.",
    "5. Do not invent facts that are not in the candidates.",
    "Return JSON only.",
  ].join(" ");

  const compactCandidates = candidates.slice(0, 8).map((c) => ({
    source: c.source,
    id: c.id,
    title: c.title,
    date: c.date,
    url: c.url,
    product: c.product.slice(0, 500),
    hazard: c.hazard.slice(0, 400),
    remedy: c.remedy.slice(0, 600),
    lot_info: c.lotInfo,
    units: c.units,
    quote: c.quote,
    source_text: c.sourceText.slice(0, 2200),
  }));

  const userParts: Record<string, unknown>[] = [
    {
      type: "text",
      text: [
        "Extracted fields:",
        JSON.stringify(fields),
        "",
        "Candidate official recall records (JSON):",
        JSON.stringify(compactCandidates),
      ].join("\n"),
    },
  ];
  if (imageDataUrl && /^data:image\//i.test(imageDataUrl)) {
    userParts.push({ type: "image_url", image_url: { url: imageDataUrl } });
  }

  const body = {
    model: NEMOTRON_MODEL_ID,
    messages: [
      { role: "system", content: system },
      { role: "user", content: userParts },
    ],
    temperature: 0.1,
    max_tokens: 2500,
    chat_template_kwargs: { enable_thinking: false },
    response_format: {
      type: "json_schema",
      json_schema: { name: "recall_verdict", strict: true, schema: JUDGE_SCHEMA },
    },
  };

  const { content, usage } = await chatCompletion(body, 40000);
  const raw = JSON.parse(stripJsonFence(content)) as NemotronJudgeResult["raw"];
  return { raw, usage: usageCost(usage.prompt_tokens || 0, usage.completion_tokens || 0) };
}
