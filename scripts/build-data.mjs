#!/usr/bin/env node
/**
 * Builds the compact CPSC recall index that ships with RecallRadar.
 *
 * Source: U.S. Consumer Product Safety Commission — SaferProducts.gov recall REST API
 *   https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=YYYY-MM-DD
 * The API is public, key-free, and its data is a U.S. Government work (public domain).
 *
 * Usage:  node scripts/build-data.mjs [YYYY-MM-DD]
 * Writes: data/cpsc-index.json  (and data/cpsc-raw.json when fetching live)
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const DATA = path.join(ROOT, "data");

const SINCE = process.argv[2] || "2025-12-01";
const API = `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=${SINCE}`;

const trim = (s, n) => {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
};
const joinNames = (arr, key = "Name") =>
  (arr || []).map((x) => x?.[key]).filter(Boolean).join(" ").replace(/\s+/g, " ").trim();

async function main() {
  fs.mkdirSync(DATA, { recursive: true });
  let raw;
  const rawPath = path.join(DATA, "cpsc-raw.json");
  if (process.env.USE_LOCAL_RAW === "1" && fs.existsSync(rawPath)) {
    raw = JSON.parse(fs.readFileSync(rawPath, "utf8"));
  } else {
    console.log(`Fetching CPSC recalls since ${SINCE} …`);
    const res = await fetch(API, { headers: { Accept: "application/json" } });
    if (!res.ok) throw new Error(`CPSC API ${res.status}`);
    raw = await res.json();
    fs.writeFileSync(rawPath, JSON.stringify(raw));
  }
  console.log(`CPSC records: ${raw.length}`);

  const records = raw
    .map((r) => {
      const products = (r.Products || []).map((p) => ({
        name: trim(p.Name, 180),
        model: trim(p.Model, 80),
        type: trim(p.Type, 80),
        units: trim(p.NumberOfUnits, 120),
      }));
      const models = [...new Set((r.Products || []).map((p) => p.Model).filter(Boolean))];
      return {
        n: String(r.RecallNumber || ""),
        d: String(r.RecallDate || "").slice(0, 10),
        t: trim(r.Title, 260),
        u: String(r.URL || ""),
        desc: trim(r.Description, 1400),
        products: products,
        models: models.map((m) => trim(m, 120)).slice(0, 20),
        upc: (r.ProductUPCs || []).map((x) => String(x?.UPC || x || "")).filter(Boolean).slice(0, 20),
        hazard: trim(joinNames(r.Hazards), 600),
        remedy: trim(joinNames(r.Remedies), 900),
        remedyOptions: (r.RemedyOptions || []).map((o) => o.Option).filter(Boolean),
        units: trim((r.Products || []).map((p) => p.NumberOfUnits).filter(Boolean).join(" "), 160),
        contact: trim(r.ConsumerContact, 500),
        images: (r.Images || []).map((i) => ({ url: i.URL, caption: trim(i.Caption, 180) })).slice(0, 6),
        injuries: trim(joinNames(r.Injuries), 400),
        mfr: (r.Manufacturers || []).map((m) => trim(m.Name, 140)).filter(Boolean).slice(0, 6),
        retailer: (r.Retailers || []).map((m) => trim(m.Name, 200)).filter(Boolean).slice(0, 6),
      };
    })
    .filter((r) => r.n && r.t)
    .sort((a, b) => (a.d < b.d ? 1 : -1));

  const index = {
    generatedAt: new Date().toISOString(),
    source: "CPSC SaferProducts.gov Recall REST API",
    sourceUrl: API,
    since: SINCE,
    count: records.length,
    records,
  };
  const out = path.join(DATA, "cpsc-index.json");
  fs.writeFileSync(out, JSON.stringify(index));
  console.log(`Wrote ${out} (${(fs.statSync(out).size / 1024).toFixed(0)} KB, ${records.length} records)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
