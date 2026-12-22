// One-click sample gallery — real, recent recall records (see data/samples.json).
import samplesJson from "@/data/samples.json";
import type { ExtractedFields } from "./types";
import { EMPTY_FIELDS } from "./types";

export interface Sample {
  id: string;
  title: string;
  kind: "photo" | "text" | "vehicle";
  source: "CPSC" | "openFDA" | "NHTSA" | "NONE";
  recallNumber: string;
  recallDate: string;
  blurb: string;
  image: string | null;
  imageAlt: string;
  officialUrl: string;
  expectedVerdict: "RECALLED" | "CHECK DETAILS" | "NOT FOUND";
  fields: ExtractedFields;
  demoNote: string;
}

interface RawSample extends Omit<Sample, "fields"> {
  fields: Partial<ExtractedFields>;
}

const raw = samplesJson as unknown as { samples: RawSample[]; generatedAt: string; note: string };

export const SAMPLES: Sample[] = raw.samples.map((s) => ({
  ...s,
  fields: { ...EMPTY_FIELDS, ...s.fields, confidence: (s.fields.confidence || {}) as Record<string, number>, clarifying_question: s.fields.clarifying_question ?? null },
}));

export const GALLERY_SAMPLES: Sample[] = SAMPLES.filter((s) => s.id !== "clean-zojirushi");
export const CLEAN_SAMPLE: Sample | undefined = SAMPLES.find((s) => s.id === "clean-zojirushi");

export function getSample(id: string): Sample | undefined {
  return SAMPLES.find((s) => s.id === id);
}

export interface SampleTile {
  kicker: string;
  big: string;
  rows: string[];
}

/** Typographic "label tile" for type-in samples that have no photograph. */
export function sampleTile(s: Sample): SampleTile | null {
  if (s.kind === "vehicle") {
    return {
      kicker: "NHTSA · VEHICLE",
      big: s.title,
      rows: [`${s.fields.vehicle_year} ${s.fields.vehicle_make} ${s.fields.vehicle_model}`.trim(), "recallsByVehicle · live lookup"],
    };
  }
  if (s.kind === "text") {
    if (s.source === "openFDA") {
      const shortProduct = s.fields.product_name.split(/ nutritionally/i)[0];
      return {
        kicker: "openFDA · FOOD",
        big: s.fields.brand,
        rows: [shortProduct, s.fields.upc ? `UPC ${s.fields.upc}` : "", s.fields.lot_code ? `LOT ${s.fields.lot_code}` : ""].filter(Boolean),
      };
    }
    return {
      kicker: "TYPED LABEL",
      big: s.fields.brand || s.title,
      rows: [s.fields.product_name, s.fields.model ? `MODEL ${s.fields.model}` : ""].filter(Boolean),
    };
  }
  return null;
}

export function sampleMeta(s: Sample) {
  return {
    id: s.id,
    title: s.title,
    kind: s.kind,
    source: s.source,
    recallNumber: s.recallNumber,
    recallDate: s.recallDate,
    blurb: s.blurb,
    image: s.image,
    imageAlt: s.imageAlt,
    officialUrl: s.officialUrl,
    expectedVerdict: s.expectedVerdict,
    demoNote: s.demoNote,
    tile: sampleTile(s),
  };
}
