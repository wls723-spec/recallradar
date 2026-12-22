"use client";

import { useState } from "react";
import type { ScanResult } from "@/lib/types";
import { fmtDate, hostOf } from "@/lib/text";
import { ClaimKit } from "./ClaimKit";
import { EMPTY_FIELD_VALUES, FieldsEditor, toFieldValues, type FieldValues } from "./FieldsEditor";
import { ArrowUpRight, CheckIcon } from "./icons";

interface Props {
  result: ScanResult;
  photoPreview?: string | null;
  saved?: boolean;
  onRecheck: (fields: FieldValues) => void;
  onNewCheck: () => void;
  onSaveWatch: (result: ScanResult) => void;
}

function ConfidenceChip({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <span className="chip">
      <span>{label}</span>
      <b>{value}</b>
    </span>
  );
}

export function ResultView({ result, photoPreview, saved, onRecheck, onNewCheck, onSaveWatch }: Props) {
  const v = result.verdict;
  const [editing, setEditing] = useState(false);
  const [editValues, setEditValues] = useState<FieldValues>(EMPTY_FIELD_VALUES);
  const d = result.diagnostics;
  const best = result.candidates.find((c) => c.source !== "Tavily" && c.id === v.recallId) || result.candidates.find((c) => c.source !== "Tavily") || null;
  const officialUrl = best?.url || v.claimUrl || "";
  const verified = result.citations.filter((c) => c.verified);
  const engineLabel = v.engine === "nemotron" ? `${d.model.id} · ${d.model.host}` : "rule-based verification (Demo mode)";
  const extracted = result.extracted;
  const img = photoPreview || result.input.image || null;

  function openEditor() {
    setEditValues(toFieldValues(extracted));
    setEditing(true);
  }

  return (
    <div>
      <section className="verdict" data-verdict={v.verdict} aria-live="polite">
        <div className="verdict-top">
          <div>
            <div className="verdict-eye">
              Verdict · checked {new Date(d.checkedAt).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })}
            </div>
            <div className="verdict-word">{v.verdict}</div>
            {v.recallId ? (
              <div className="verdict-id">
                {best?.source || "Official"} recall number
                <b>{v.recallId}</b>
              </div>
            ) : (
              <div className="verdict-id">
                No matching record
                <b style={{ fontSize: 15 }}>checked {d.sourcesQueried.length} sources</b>
              </div>
            )}
          </div>
          <div>
            {v.recallId ? (
              <>
                <div className="verdict-headline">{v.headline}</div>
                <div className="verdict-facts">
                  {[
                    best?.source || "",
                    best?.date ? fmtDate(best.date) : "",
                    v.units ? v.units : "",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </div>
                {officialUrl && (
                  <a className="text-link" href={officialUrl} target="_blank" rel="noreferrer" style={{ display: "inline-block", marginTop: 10, fontSize: 13.5 }}>
                    Open the official notice ↗
                  </a>
                )}
              </>
            ) : (
              <>
                <div className="verdict-headline">Not on any official recall list we checked.</div>
                <div className="verdict-facts">
                  CPSC ({d.cpscIndex.count} records) · openFDA food &amp; device · NHTSA · Tavily
                </div>
              </>
            )}
            <div className="verdict-facts" style={{ marginTop: 10 }}>
              confidence {Math.round(v.confidence * 100)}% · {engineLabel} · {Math.round(d.totalMs / 100) / 10}s
            </div>
          </div>
        </div>

        <p className="verdict-summary">{v.summary}</p>
        {v.rationale && <p className="rationale">{v.rationale}</p>}

        {v.clarifying_question && (
          <div className="clarify">
            <div>
              <b>One thing to check before you claim.</b> {v.clarifying_question}
            </div>
            <button type="button" className="btn small" onClick={openEditor}>
              Enter the code &amp; re-check
            </button>
          </div>
        )}

        {v.verdict !== "NOT FOUND" && best && (
          <div className="evidence-grid">
            <div>
              <div className="ev-label">Hazard listed in the notice</div>
              <p className="ev-text">{v.hazard || best.hazard || "—"}</p>
              {result.citations.find((c) => /hazard/i.test(c.text)) && (
                <div className="quote">
                  “{result.citations.find((c) => /hazard/i.test(c.text))!.quote}”
                  <br />
                  <a href={result.citations.find((c) => /hazard/i.test(c.text))!.sourceUrl} target="_blank" rel="noreferrer">
                    {hostOf(result.citations.find((c) => /hazard/i.test(c.text))!.sourceUrl)} · verified quote ↗
                  </a>
                </div>
              )}
            </div>
            <div>
              <div className="ev-label">Remedy &amp; how to claim</div>
              <p className="ev-text">{v.remedy || best.remedy || "—"}</p>
              {v.remedyOptions.length > 0 && (
                <div className="chips">
                  {v.remedyOptions.map((o) => (
                    <span className="chip" key={o}>
                      <span>remedy</span>
                      <b>{o}</b>
                    </span>
                  ))}
                </div>
              )}
              {v.consumerContact && (
                <p className="ev-text" style={{ fontSize: 13.5, color: "var(--muted)", marginTop: 12 }}>
                  <span className="ev-label" style={{ marginBottom: 4, display: "block" }}>
                    Consumer contact
                  </span>
                  {v.consumerContact}
                </p>
              )}
            </div>
          </div>
        )}

        <div className="fields-bar">
          <span className="fields-bar-label">Extracted fields</span>
          <ConfidenceChip label="brand" value={extracted.brand} />
          <ConfidenceChip label="product" value={extracted.product_name} />
          <ConfidenceChip label="model" value={extracted.model} />
          <ConfidenceChip label="lot" value={extracted.lot_code} />
          <ConfidenceChip label="date code" value={extracted.date_code} />
          <ConfidenceChip label="serial" value={extracted.serial} />
          <ConfidenceChip label="UPC" value={extracted.upc} />
          <ConfidenceChip label="vehicle" value={[extracted.vehicle_year, extracted.vehicle_make, extracted.vehicle_model].filter(Boolean).join(" ")} />
          <button type="button" className="link-btn" onClick={() => (editing ? setEditing(false) : openEditor())}>
            {editing ? "Close" : "Edit & re-check"}
          </button>
        </div>

        {img && (
          <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={img} alt="The label photo that was checked" style={{ width: 64, height: 64, objectFit: "contain", background: "#fff", border: "1px solid var(--line)", borderRadius: 3, padding: 4 }} />
            <div style={{ fontSize: 11.5, color: "var(--muted)", lineHeight: 1.5 }}>
              <b style={{ color: "var(--ink-2)", fontWeight: 600 }}>Extraction:</b> {extracted.extractor === "nemotron" ? "NVIDIA Nemotron 3.5 Super VL (live)" : extracted.extractor === "demo-cached" ? "cached sample reading (Demo)" : "typed fields"}
              <br />
              {extracted.extractorNote}
            </div>
          </div>
        )}

        {editing && (
          <div className="edit-panel">
            <div className="ev-label">Edit the label fields and re-run the check</div>
            <FieldsEditor values={editValues} onChange={setEditValues} idPrefix="edit" />
            <div className="edit-actions">
              <button
                type="button"
                className="btn"
                onClick={() => {
                  setEditing(false);
                  onRecheck(editValues);
                }}
              >
                Re-check with these fields
              </button>
              <button type="button" className="btn ghost" onClick={() => setEditing(false)}>
                Cancel
              </button>
            </div>
          </div>
        )}

        <div className="edit-actions" style={{ marginTop: 18 }}>
          {officialUrl && (
            <a className="btn" href={officialUrl} target="_blank" rel="noreferrer">
              Open official notice <ArrowUpRight />
            </a>
          )}
          <button type="button" className="btn ghost" onClick={() => onSaveWatch(result)}>
            {saved ? <CheckIcon /> : null}
            {saved ? "Saved to watchlist" : "Save to watchlist"}
          </button>
          <button type="button" className="btn ghost" onClick={onNewCheck}>
            New check
          </button>
        </div>
      </section>

      {/* ── Citations ─────────────────────────────────────────── */}
      <details className="fold" open>
        <summary>
          Cited from official records — {verified.length} verified quote{verified.length === 1 ? "" : "s"}
        </summary>
        <div className="fold-body">
          {verified.length === 0 ? (
            <p className="kit-note">
              No claim was made without a citation: {v.verdict === "NOT FOUND" ? "no recall matched, so there is nothing to quote." : "no verified quote was available."}
            </p>
          ) : (
            <div className="cite-list">
              {verified.map((c, i) => (
                <div className="cite" key={i}>
                  <div className="src-tag">{c.source}</div>
                  <div>
                    <div className="cite-text">
                      {c.text}
                      <span className="verified">
                        <CheckIcon /> quote verified
                      </span>
                    </div>
                    <div className="cite-quote">“{c.quote}”</div>
                    <a className="cite-link" href={c.sourceUrl} target="_blank" rel="noreferrer">
                      {hostOf(c.sourceUrl)} ↗
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {/* ── Candidates ────────────────────────────────────────── */}
      <details className="fold" open={v.verdict !== "NOT FOUND"}>
        <summary>Candidate records — {result.candidates.length} found across CPSC · openFDA · NHTSA · Tavily</summary>
        <div className="fold-body">
          {result.candidates.length === 0 ? (
            <p className="kit-note">No candidate record passed the match gate for these fields.</p>
          ) : (
            <div className="cand-list">
              {result.candidates.map((c, i) => (
                <div className={`cand ${i === 0 && c.source !== "Tavily" ? "is-top" : ""}`} key={`${c.source}-${c.id}-${i}`}>
                  <div className="src-tag">{c.source}</div>
                  <div>
                    <div className="cand-title">
                      <a href={c.url} target="_blank" rel="noreferrer">
                        {c.title}
                      </a>
                    </div>
                    <div className="cand-meta">
                      {[c.id, c.date ? fmtDate(c.date) : "", c.matchedFields.join(" · ")].filter(Boolean).join("  ·  ")}
                    </div>
                  </div>
                  <div className="cand-score">
                    <b>{c.score.toFixed(1)}</b>
                    match score
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </details>

      {/* ── Sources checked ───────────────────────────────────── */}
      <details className="fold" open>
        <summary>Sources checked — queries, hits, latency</summary>
        <div className="fold-body">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: "26%" }}>Source</th>
                <th>Query</th>
                <th className="num" style={{ width: 48 }}>
                  Hits
                </th>
                <th className="num" style={{ width: 60 }}>
                  ms
                </th>
              </tr>
            </thead>
            <tbody>
              {d.sourcesQueried.map((s, i) => (
                <tr key={i}>
                  <td>
                    {s.name}
                    <br />
                    <span style={{ color: "var(--muted)" }}>{s.note}</span>
                  </td>
                  <td style={{ overflowWrap: "anywhere" }}>{s.query}</td>
                  <td className="num">{s.hits}</td>
                  <td className={`num ${s.ok ? "ok" : "fail"}`}>{s.ok ? s.ms : "err"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {/* ── How we checked ────────────────────────────────────── */}
      <details className="fold">
        <summary>How we checked — model, tokens, timing, privacy</summary>
        <div className="fold-body">
          <dl className="kv">
            <dt>model</dt>
            <dd>{d.model.id}</dd>
            <dt>hosting provider</dt>
            <dd>
              {d.model.host} · {d.model.baseUrl} · direct API call
            </dd>
            <dt>mode</dt>
            <dd>{d.model.mode === "live" ? "live Nemotron extraction + judgment" : "demo — cached sample extraction + rule-based verification (NEBIUS_API_KEY not connected)"}</dd>
            <dt>engine used</dt>
            <dd>{v.engine === "nemotron" ? "NVIDIA Nemotron 3.5 Super VL" : "rule-based evidence matcher (Demo)"}</dd>
            <dt>tokens</dt>
            <dd>
              {d.tokens.input} input · {d.tokens.output} output · ${d.tokens.costUsd.toFixed(5)}
            </dd>
            <dt>Tavily</dt>
            <dd>
              POST /search · “{d.tavily.query}” · {d.tavily.results} results · {d.tavily.ms} ms
            </dd>
            <dt>CPSC index</dt>
            <dd>
              {d.cpscIndex.count} records since {d.cpscIndex.since} · snapshot {d.cpscIndex.generatedAt.slice(0, 10)}
            </dd>
            <dt>steps</dt>
            <dd>{d.steps.map((s) => `${s.label} ${s.ms}ms`).join(" → ")} · total {d.totalMs}ms</dd>
            <dt>checked at</dt>
            <dd>{d.checkedAt}</dd>
            <dt>privacy</dt>
            <dd>The photo was processed in memory for this single check and never written to disk or a database.</dd>
          </dl>
        </div>
      </details>

      <ClaimKit result={result} />

      <p className="disclaimer">
        RecallRadar is not a safety or legal determination. Official recall notices can be updated after publication. Always open
        the official notice above and confirm the model, lot and remedy before acting. If a product has injured someone, contact
        the manufacturer and report it at SaferProducts.gov.
      </p>
    </div>
  );
}
