# RecallRadar

**Snap the label. Know the recall. Claim the refund.**

A consumer-safety agent for the **Nebius AI Builder Hackathon**. Photograph the label on a product in your home — RecallRadar reads the brand, model and lot code with **NVIDIA Nemotron 3.5 Super VL**, checks the official **CPSC, openFDA and NHTSA** recall records plus live **Tavily** search, and gives you a verdict with the evidence, a ready-to-send claim email, a checklist and a calendar reminder.

- Live demo: **https://recallradar-app.vercel.app**
- Model: `nvidia/Nemotron-3.5-Super-VL` hosted on **Nebius Token Factory** (public inference API, called directly — no third-party router)
- License: MIT

---

## Why

Recalls are published as dense notices keyed by model, lot, date code, serial and UPC. Consumers rarely know whether the thing in their drawer is "that" recall — and most recalled products are never returned or repaired because nobody realises they own one.

In the 30 days before this project was built (2026-11-22 → 2026-12-22):

- **CPSC** published 55 recalls (39 in December alone) — Nutribullet blenders (31.5M units), over a million DEWALT saw blades, infant bouncers, power banks.
- **openFDA** published 121 food and 369 device enforcement records in November–December 2026.
- **NHTSA** returned 14 open campaigns for a single 2025 pickup truck model year.

Existing tools are keyword subscriptions: you must already know what to search for. RecallRadar closes the loop from **photo → verdict → claim**.

## What it does

1. **One-click sample gallery** — six real, recent recalls from CPSC / openFDA / NHTSA (plus a "not recalled" product to show the honest negative path). No photo or login needed for judges.
2. **Live upload or type-in** — drop a photo of a label / nameplate / box, or type the brand & model. Photos are resized in the browser (EXIF stripped) and processed in memory — never stored.
3. **Agent pipeline** — `Extract → Search → Verify → Verdict → Claim Kit`, streamed over SSE (`text/event-stream`) so the timeline reflects the real work.
4. **Three verdicts** — `RECALLED`, `CHECK DETAILS` (brand/product match but a decisive model/lot code is missing, with a clarifying question), `NOT FOUND` (with "here is exactly what we checked").
5. **Evidence** — every claim is a **verbatim quote** from an official record whose URL is on an allow-list; the result card shows the candidate records, the query sent to each database, hit counts and latency.
6. **Claim Kit** — prefilled email draft to the manufacturer (copy / `mailto:`), a step-by-step checklist derived from the remedy text, the official remedy link, and a downloadable `.ics` reminder.
7. **Watchlist** — save a product in `localStorage` and re-check later; a `NOT FOUND → RECALLED` flip is flagged as a new recall.

## How it works

```
 label photo (browser)
        │  resized ≤1400px, JPEG q0.82, EXIF stripped
        ▼
 POST /api/scan  ───────────────────────────────────────────────────────────────
 1  EXTRACT   nvidia/Nemotron-3.5-Super-VL  →  JSON schema
              {brand, product_name, category, model, lot_code, date_code,
               serial, upc, confidence{}, clarifying_question}
 2  SEARCH    CPSC SaferProducts.gov index (609 records since 2025-12-01)
              + openFDA food & device enforcement      (live, key-free)
              + NHTSA recallsByVehicle                  (live, key-free, vehicles)
              + Tavily Search, official domains only    (live, POST /search)
 3  VERIFY    field-by-field matching; citations must be verbatim substrings
              of the source text and URLs must be on the official allow-list
 4  VERDICT   RECALLED · CHECK DETAILS · NOT FOUND   (+ rationale)
 5  CLAIM KIT email draft · checklist · official link · .ics reminder
        │
        ▼  SSE events: step(start/done) … result
```

### NVIDIA Nemotron 3.5 Super VL — where and how it is used

| | |
|---|---|
| **Model version** | `nvidia/Nemotron-3.5-Super-VL` — 121B total (A12B active), FP4/BF16, 1,024K context, Text/Image/Video → Text, tool calling, reasoning, structured output |
| **Hosting provider** | **Nebius Token Factory** public inference API — `https://api.tokenfactory.nebius.com/v1` (override with `NEBIUS_API_BASE_URL`), OpenAI-compatible `POST /chat/completions`, called **directly** from this app's server route (no third-party router) |
| **1) Label extraction** | Vision + structured output (`response_format: json_schema`): reads tilted, dense real-world labels and returns the fields above; asks a clarifying question only when a decisive code is missing. |
| **2) Verification / judgment** | Receives the extracted fields, the candidate official records and the photo; decides `RECALLED` / `CHECK DETAILS` / `NOT FOUND` and produces claims that must each carry a quote + official URL. |

**Guardrail:** the app verifies every quote against the source text and every URL against `cpsc.gov`, `saferproducts.gov`, `fda.gov`, `nhtsa.gov`, `canada.ca` (plus the brand's own domain). A `RECALLED` verdict requires at least **two verified citations**; otherwise it is lowered to `CHECK DETAILS`. Unverified claims are dropped.

**Demo mode (honest fallback while the Nebius Builder Program key is pending):** with no `NEBIUS_API_KEY` the app still runs end-to-end — the sample gallery uses a **cached vision reading** of the CPSC photo, and verification is a transparent **rule-based matcher** applying the same rules. Set `NEBIUS_API_KEY` and the very same pipeline switches to live Nemotron extraction and judgment — no code change. The UI states the current mode everywhere (header, hero panel, result card, "How we checked").

```bash
# OpenAI-compatible call made by lib/nemotron.ts
curl https://api.tokenfactory.nebius.com/v1/chat/completions \
  -H "Authorization: Bearer $NEBIUS_API_KEY" -H "Content-Type: application/json" \
  -d '{"model":"nvidia/Nemotron-3.5-Super-VL","messages":[…],
       "response_format":{"type":"json_schema","json_schema":{"name":"label_extraction","strict":true,"schema":{…}}}}'
```

### Tavily — runtime calls

- **`POST https://api.tavily.com/search`** (`lib/tavily.ts`) with `include_domains: ["cpsc.gov","saferproducts.gov","fda.gov","accessdata.fda.gov","nhtsa.gov","canada.ca","recalls-rappels.canada.ca"]` — finds official recall notices, manufacturer notices and Health Canada alerts, and its snippets participate in citation verification.
- Search/listing pages are filtered out; duplicates are removed by normalised URL; every result shown carries its link.
- In the result card, the "Sources checked" table shows the exact Tavily query, result count and latency.

### Official data sources

| Source | Endpoint | Usage |
|---|---|---|
| **CPSC** SaferProducts.gov Recall API | `https://www.saferproducts.gov/RestWebServices/Recall?format=json&RecallDateStart=YYYY-MM-DD` | Bundled snapshot `data/cpsc-index.json` (609 records since 2025-12-01). U.S. Government work — public domain. |
| **openFDA** enforcement | `https://api.fda.gov/{food,device}/enforcement.json` | Live per scan: `search=recalling_firm:"…" OR (product_description:… AND product_description:…)`. |
| **NHTSA** | `https://api.nhtsa.gov/recalls/recallsByVehicle?make=&model=&modelYear=` | Live when vehicle make + model are given. |
| **Tavily** | `https://api.tavily.com/search` | Live, official domains only. |

Sample photographs in `public/samples/` are CPSC recall photographs (U.S. Government work, public domain) from the recall pages listed in `data/samples.json`.

## Sample gallery (all real, recent, linked to the official record)

| Sample | Source | Recall | What it demonstrates |
|---|---|---|---|
| Nutribullet 600 & 900 Series | CPSC | `27122` (2026-12-10) | RECALLED · 31.5M units · `600W` code match |
| DEWALT 10" Circular Saw Blade | CPSC | `27141` (2026-12-17) | RECALLED · `DWA11080` model match · refund |
| Coleman 424 / 425 Camping Stove | CPSC | `27125` (2026-12-10) | RECALLED · model `424` · free repair |
| Kidsview Infant Bouncer | CPSC | `27092` (2026-11-19) | RECALLED · date code `2022/09` |
| HALO Lipstick Power Bank | CPSC | `27131` (2026-12-10) | **CHECK DETAILS** · model code missing (HAL-PBK-0060…0087) |
| Huel Unflavored & Unsweetened | openFDA | `H-0285-2027` (2026-12-16) | RECALLED · lot `MK6201` + UPC match |
| 2025 Ford F-150 | NHTSA | `26V655000` (2026-10-06) | RECALLED · live `recallsByVehicle` |
| Zojirushi NS-ZCC10 | — | — | **NOT FOUND** · shows exactly what was checked |

## Quickstart

```bash
npm install
cp .env.example .env.local        # add NEBIUS_API_KEY and TAVILY_API_KEY
npm run dev                       # http://localhost:3210
```

Optional:

```bash
npm run data:build                # refresh data/cpsc-index.json from the live CPSC API (default since 2025-12-01)
npm run verify:apis               # live smoke test: CPSC, openFDA food/device, NHTSA, Tavily
npm run typecheck && npm run build
```

### Environment variables

| Variable | Required | Purpose |
|---|---|---|
| `NEBIUS_API_KEY` | for live Nemotron | Token Factory API key. Without it the app runs in Demo mode (cached sample vision reading + rule-based verification). |
| `NEBIUS_API_BASE_URL` | no | Defaults to `https://api.tokenfactory.nebius.com/v1`. |
| `TAVILY_API_KEY` | recommended | Tavily Search (`POST /search`). Without it the Tavily source is skipped and shown as not configured. |

No key is ever sent to the browser: all model and search calls happen in server route handlers.

## Deployment (Vercel Hobby)

- Project: `wls723-6371s-projects/recallradar-ai` · production domain **https://recallradar-app.vercel.app** (also reachable at the claimed deployment alias `brisk-glacier-r45itot.tmp.now`).
- Built from this repository's `main` with `vercel deploy --temporary` (anonymous build, then claimed into the account) — the same Next.js build as `npm run build`.
- **Environment variables on Vercel:** add `TAVILY_API_KEY` (and `NEBIUS_API_KEY` once the Token Factory key arrives) in *Project → Settings → Environment Variables* (Production + Preview), then redeploy — or from the CLI after `vercel login`:

  ```bash
  vercel link --project recallradar-ai
  vercel env add TAVILY_API_KEY production
  vercel env add NEBIUS_API_KEY production   # optional: switches extraction + judgment to live Nemotron
  vercel --prod
  ```

  Until `TAVILY_API_KEY` is set on Vercel the live deployment runs the Demo path: CPSC snapshot + live openFDA + live NHTSA work, Tavily is shown as *not configured*.
- Note: `recallradar.vercel.app` and `recallradar-ai.vercel.app` were already taken by other projects, hence `recallradar-app.vercel.app`.

## API

- `POST /api/scan` — body `{ "sampleId": "nutribullet-600-900" }` or `{ "imageDataUrl": "data:image/jpeg;base64,…", "fields": { "brand": "…", "model": "…" } }` or `{ "fields": { … } }`. Responds with an SSE stream of `step` events and one final `result` (or `error`). Images ≤ ~6 MB after browser compression. In-memory rate limit: 20 scans / minute / IP.
- `GET /api/meta` — Nemotron/Tavily connection status, CPSC index metadata, sample metadata.

## Project structure

```
app/
  page.tsx                 server entry (passes mode + samples)
  api/scan/route.ts        SSE agent endpoint
  api/meta/route.ts        status + samples
  globals.css              editorial design system (Tailwind CSS v4 + custom CSS)
components/
  Scanner.tsx              hero, upload/type-in panel, sample gallery, watchlist, timeline
  ResultView.tsx           verdict, hazards/remedy, citations, candidates, sources, "how we checked"
  ClaimKit.tsx             email draft, checklist, .ics download, official links
  FieldsEditor.tsx         editable label fields
lib/
  nemotron.ts              Nemotron 3.5 Super VL client on Nebius Token Factory (extraction + judgment)
  tavily.ts                Tavily Search client (official domains only)
  cpsc.ts                  bundled CPSC index search + scoring
  openfda.ts               openFDA food/device enforcement search
  nhtsa.ts                 NHTSA recallsByVehicle search
  judge.ts                 rule-based verifier + citation verification + Nemotron output guardrails
  claimkit.ts              email / checklist / .ics generation
  agent.ts                 the agent loop (Extract → Search → Verify → Verdict → Claim)
  text.ts                  normalisation, tokenising, URL/e-mail parsing, allow-list
data/
  cpsc-index.json          CPSC recall snapshot (609 records, 2025-12-01 → 2026-12-22)
  samples.json             sample gallery with cached demo readings
scripts/
  build-data.mjs           rebuild the CPSC snapshot
  verify-apis.mjs          live API smoke test
  test-scan-local.py       runs every sample through /api/scan and prints verdicts
  shots.py                 Playwright screenshots + overflow/console checks
public/samples/            CPSC recall photographs used by the sample gallery
```

## Verification

- `npm run verify:apis` → all five live checks pass (CPSC, openFDA food, openFDA device, NHTSA, Tavily) — HTTP 200.
- `scripts/test-scan-local.py` → 6 RECALLED samples, 1 CHECK DETAILS (HALO), 1 NOT FOUND (Zojirushi), 0 errors; every claim verified verbatim.
- Playwright: desktop 1440 px and mobile 390/414 px screenshots; **0 console errors**, **0 px horizontal overflow**.
- `npm run build` — Next.js 16.5.3 production build, TypeScript strict.

## Privacy & limits

- Photos are resized in the browser, sent over HTTPS for that single check and never written to disk or a database.
- The watchlist lives in `localStorage` only.
- RecallRadar is **not a safety or legal determination**. Official notices can change; always open the official notice before acting.
- Coverage: CPSC (U.S. consumer products), openFDA (food/device), NHTSA (vehicles); other countries are reachable only through official-domain Tavily results.
- Recall photos are compared by Nemotron when both photos are available; the sample gallery uses the official CPSC photograph itself.

## License

MIT — see [LICENSE](./LICENSE).
