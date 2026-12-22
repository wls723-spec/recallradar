export interface HowItWorksProps {
  connected: boolean;
  model: string;
  host: string;
  indexMeta: { count: number; since: string; generatedAt: string };
}

const STEPS = [
  {
    n: "01",
    name: "Extract",
    text: "NVIDIA Nemotron 3.5 Super VL reads the label photo — brand, product, model/SKU, lot and date codes, serial, UPC — and asks one clarifying question when a decisive code is missing.",
  },
  {
    n: "02",
    name: "Search",
    text: "Parallel queries to the CPSC SaferProducts.gov recall index, openFDA food & device enforcement, NHTSA recallsByVehicle, and live Tavily Search restricted to official recall domains.",
  },
  {
    n: "03",
    name: "Verify",
    text: "Candidates are matched field by field. Nemotron compares the photo with official records; every quote is verified verbatim against the source text and every URL against an official allowlist. No citation, no claim.",
  },
  {
    n: "04",
    name: "Claim",
    text: "A verdict card with the recall number, hazard, remedy and sources — plus a Claim Kit: a ready-to-send email, a checklist, the official remedy link and a calendar reminder.",
  },
];

export function HowItWorks({ connected, model, host, indexMeta }: HowItWorksProps) {
  return (
    <section className="how" id="how">
      <div className="wrap">
        <div className="section-head">
          <div>
            <h2 className="section-title">
              How <em>RecallRadar</em> checks a label
            </h2>
            <p className="section-sub">
              One vision-language model does the reading and the cross-checking. Three public recall databases and live web
              grounding supply the evidence. Every claim carries its source.
            </p>
          </div>
        </div>

        <div className="how-grid">
          {STEPS.map((s) => (
            <div className="how-step" key={s.n}>
              <div className="how-num">{s.n}</div>
              <div className="how-name">{s.name}</div>
              <p className="how-text">{s.text}</p>
            </div>
          ))}
        </div>

        <div className="diagram" role="img" aria-label="RecallRadar architecture: label photo, Nemotron 3.5 Super VL on Nebius Token Factory, CPSC openFDA NHTSA Tavily, verdict and claim kit">
          <div className="diagram-node">
            <div className="diagram-k">Input</div>
            <div className="diagram-v">Label photo · or typed fields</div>
            <div className="diagram-d">resized in your browser · never stored on a server</div>
          </div>
          <div className="diagram-node">
            <div className="diagram-k">Model</div>
            <div className="diagram-v">NVIDIA Nemotron 3.5 Super VL</div>
            <div className="diagram-d">called directly on Nebius Token Factory · {model}</div>
          </div>
          <div className="diagram-node">
            <div className="diagram-k">Evidence</div>
            <div className="diagram-v">CPSC · openFDA · NHTSA · Tavily Search</div>
            <div className="diagram-d">structured recall records + official-domain web grounding</div>
          </div>
          <div className="diagram-node">
            <div className="diagram-k">Output</div>
            <div className="diagram-v">Verdict + Claim Kit</div>
            <div className="diagram-d">RECALLED / CHECK DETAILS / NOT FOUND · email · checklist · .ics</div>
          </div>
        </div>

        <dl className="facts" id="data">
          <div className="fact">
            <dt>Model &amp; version</dt>
            <dd>
              <code>nvidia/Nemotron-3.5-Super-VL</code> — 121B (A12B active), FP4/BF16, 1,024K context, text + image → text
            </dd>
          </div>
          <div className="fact">
            <dt>Hosting provider</dt>
            <dd>
              <strong>Nebius Token Factory</strong> public inference API, called directly from our server route — no third-party
              router.
            </dd>
          </div>
          <div className="fact">
            <dt>Official recall data</dt>
            <dd>
              CPSC SaferProducts.gov Recall REST API (snapshot: {indexMeta.count} records since {indexMeta.since}) · openFDA food
              &amp; device enforcement · NHTSA <code>recallsByVehicle</code>
            </dd>
          </div>
          <div className="fact">
            <dt>Web grounding</dt>
            <dd>
              Tavily <code>POST /search</code> — restricted to cpsc.gov, saferproducts.gov, fda.gov, nhtsa.gov, canada.ca
            </dd>
          </div>
          <div className="fact">
            <dt>Current mode</dt>
            <dd>
              {connected ? (
                <>Live — Nemotron extraction and judgment are active on {host}.</>
              ) : (
                <>
                  Demo — cached sample vision readings + rule-based verification. Set <code>NEBIUS_API_KEY</code> and the same
                  code switches to live Nemotron extraction and judgment with no other change.
                </>
              )}
            </dd>
          </div>
          <div className="fact">
            <dt>Privacy</dt>
            <dd>
              Photos are resized in your browser, sent over HTTPS for this check only, and never written to disk or a database.
              The watchlist lives in your browser&apos;s localStorage.
            </dd>
          </div>
          <div className="fact">
            <dt>Stack &amp; license</dt>
            <dd>
              Next.js 16 App Router · TypeScript · Tailwind CSS v4 · Vercel — MIT License,{" "}
              <a className="text-link" href="https://github.com/wls723-spec/recallradar" target="_blank" rel="noreferrer">
                github.com/wls723-spec/recallradar
              </a>
            </dd>
          </div>
          <div className="fact">
            <dt>Limits</dt>
            <dd>
              CPSC covers U.S. consumer products; openFDA covers food, drugs and medical devices; NHTSA covers vehicles. Recall
              photos are compared when both photos are available. Not a safety or legal determination.
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}
