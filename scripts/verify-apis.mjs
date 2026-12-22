#!/usr/bin/env node
/**
 * Live smoke test for every external API RecallRadar calls.
 *   node scripts/verify-apis.mjs
 * Exits non-zero when a required source fails. Secrets are never printed.
 */
const rows = [];

async function timed(name, fn) {
  const t0 = Date.now();
  try {
    const detail = await fn();
    rows.push({ name, ok: true, ms: Date.now() - t0, detail });
  } catch (e) {
    rows.push({ name, ok: false, ms: Date.now() - t0, detail: e instanceof Error ? e.message : String(e) });
  }
}

function parseCpscDate(s) {
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

await timed("CPSC SaferProducts.gov Recall API", async () => {
  const res = await fetch("https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=2026-12-01", {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const latest = data.map((r) => r.RecallDate).sort((a, b) => parseCpscDate(b) - parseCpscDate(a))[0];
  return `HTTP 200 · ${data.length} recalls since 2026-12-01 · latest ${String(latest).slice(0, 10)}`;
});

for (const cat of ["food", "device"]) {
  await timed(`openFDA ${cat} enforcement`, async () => {
    const url = `https://api.fda.gov/${cat}/enforcement.json?search=report_date:[20261101+TO+20261231]&limit=1&sort=report_date:desc`;
    const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const r = data.results?.[0];
    return `HTTP 200 · ${data.meta?.results?.total ?? "?"} records in window · latest ${r?.report_date} (${r?.recall_number})`;
  });
}

await timed("NHTSA recallsByVehicle", async () => {
  const url = "https://api.nhtsa.gov/recalls/recallsByVehicle?make=ford&model=f-150&modelYear=2025";
  const res = await fetch(url, { headers: { Accept: "application/json" }, signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const latest = (data.results || []).map((r) => r.NHTSACampaignNumber).slice(-1)[0];
  return `HTTP 200 · ${data.Count ?? 0} campaigns for 2025 Ford F-150 · e.g. ${latest}`;
});

await timed("Tavily Search (POST /search)", async () => {
  const key = process.env.TAVILY_API_KEY;
  if (!key) return "SKIPPED — TAVILY_API_KEY not set";
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      query: "Nutribullet 600 900 series blender recall CPSC",
      search_depth: "basic",
      max_results: 3,
      include_domains: ["cpsc.gov", "saferproducts.gov", "fda.gov", "nhtsa.gov"],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return `HTTP 200 · ${data.results?.length ?? 0} official-domain results · top: ${(data.results?.[0]?.url || "").slice(0, 80)}`;
});

let failed = 0;
console.log("");
for (const r of rows) {
  if (!r.ok) failed += 1;
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${r.name.padEnd(34)} ${String(r.ms).padStart(5)} ms  ${r.detail}`);
}
console.log(`\n${rows.length - failed}/${rows.length} passed`);
process.exit(failed ? 1 : 0);
