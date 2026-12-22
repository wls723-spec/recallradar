// Shared types for RecallRadar.

export interface ExtractedFields {
  brand: string;
  product_name: string;
  category: string;
  model: string;
  lot_code: string;
  date_code: string;
  serial: string;
  upc: string;
  vehicle_make: string;
  vehicle_model: string;
  vehicle_year: string;
  confidence: Record<string, number>;
  clarifying_question: string | null;
}

export const EMPTY_FIELDS: ExtractedFields = {
  brand: "",
  product_name: "",
  category: "",
  model: "",
  lot_code: "",
  date_code: "",
  serial: "",
  upc: "",
  vehicle_make: "",
  vehicle_model: "",
  vehicle_year: "",
  confidence: {},
  clarifying_question: null,
};

export type FieldKey =
  | "brand"
  | "product_name"
  | "model"
  | "lot_code"
  | "date_code"
  | "upc"
  | "vehicle_make"
  | "vehicle_model"
  | "vehicle_year";

export type SourceId = "CPSC" | "openFDA-food" | "openFDA-device" | "NHTSA" | "Tavily";

export interface Candidate {
  source: SourceId;
  /** Recall number / FDA recall number / NHTSA campaign number, or the page URL for Tavily. */
  id: string;
  title: string;
  date: string; // YYYY-MM-DD or ""
  url: string;
  product: string;
  hazard: string;
  remedy: string;
  remedyOptions: string[];
  units: string;
  contact: string;
  lotInfo: string;
  images: string[];
  /** Full text that quotes are verified against. */
  sourceText: string;
  /** Primary verbatim excerpt from the official record. */
  quote: string;
  score: number;
  matchedFields: string[];
  /** Extra factual lines (classification, manufacturer, distribution…). */
  facts?: { label: string; value: string }[];
}

export type Verdict = "RECALLED" | "CHECK DETAILS" | "NOT FOUND";

export interface Claim {
  text: string;
  quote: string;
  sourceUrl: string;
  source: string;
  verified: boolean;
}

export interface JudgeOutput {
  verdict: Verdict;
  confidence: number;
  recallId: string;
  recallNumber: string;
  headline: string;
  summary: string;
  matched_fields: string[];
  mismatched_fields: string[];
  hazard: string;
  remedy: string;
  units: string;
  consumerContact: string;
  claimUrl: string | null;
  remedyOptions: string[];
  engine: "nemotron" | "rules";
  /** Human-readable reason for the verdict, used in the result card. */
  rationale: string;
  clarifying_question: string | null;
}

export interface ClaimKit {
  emailTo: string;
  emailSubject: string;
  emailBody: string;
  checklist: string[];
  claimUrl: string | null;
  icsFilename: string;
  icsContent: string;
}

export interface StepDiagnostic {
  key: "extract" | "retrieve" | "verify" | "verdict" | "claim";
  label: string;
  ms: number;
  detail: string;
  status: "done" | "skipped";
  meta?: Record<string, unknown>;
}

export interface SourceDiagnostic {
  name: string;
  query: string;
  hits: number;
  ms: number;
  ok: boolean;
  note?: string;
}

export interface ScanDiagnostics {
  steps: StepDiagnostic[];
  sourcesQueried: SourceDiagnostic[];
  model: { id: string; host: string; baseUrl: string; mode: "live" | "demo" };
  tavily: { used: boolean; query: string; results: number; ms: number; ok: boolean };
  tokens: { input: number; output: number; costUsd: number };
  totalMs: number;
  checkedAt: string;
  cpscIndex: { count: number; since: string; generatedAt: string };
}

export interface ScanResult {
  id: string;
  createdAt: string;
  input: {
    kind: "sample" | "photo" | "text" | "vehicle";
    sampleId?: string;
    title?: string;
    blurb?: string;
    image?: string | null;
  };
  extracted: ExtractedFields & {
    extractor: "nemotron" | "demo-cached" | "user-typed" | "text-parse";
    extractorNote: string;
  };
  candidates: Candidate[];
  verdict: JudgeOutput;
  citations: Claim[];
  claimKit: ClaimKit;
  diagnostics: ScanDiagnostics;
}

export type ScanEvent =
  | {
      type: "step";
      step: StepDiagnostic["key"];
      status: "start" | "done" | "skip";
      detail: string;
      ms?: number;
      meta?: Record<string, unknown>;
    }
  | { type: "result"; result: ScanResult }
  | { type: "error"; message: string };
