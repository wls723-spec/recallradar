"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ScanEvent, ScanResult } from "@/lib/types";
import { fmtDate } from "@/lib/text";
import { ResultView } from "./ResultView";
import {
  cleanFieldValues,
  EMPTY_FIELD_VALUES,
  FieldsEditor,
  hasAnyField,
  toFieldValues,
  type FieldValues,
} from "./FieldsEditor";
import { ArrowRight, CheckIcon, CloseIcon, UploadIcon } from "./icons";

export interface SampleTile {
  kicker: string;
  big: string;
  rows: string[];
}

export interface SampleMeta {
  id: string;
  title: string;
  kind: "photo" | "text" | "vehicle";
  source: string;
  recallNumber: string;
  recallDate: string;
  blurb: string;
  image: string | null;
  imageAlt: string;
  officialUrl: string;
  expectedVerdict: string;
  demoNote: string;
  tile?: SampleTile | null;
}

interface Props {
  samples: SampleMeta[];
  cleanSample: SampleMeta | null;
  connected: boolean;
  model: string;
  host: string;
  tavilyConnected: boolean;
  indexMeta: { count: number; since: string; generatedAt: string };
}

type StepKey = "extract" | "retrieve" | "verify" | "verdict" | "claim";
type StepState = Record<StepKey, { status: "pending" | "active" | "done"; detail?: string; ms?: number }>;

const STEP_ORDER: StepKey[] = ["extract", "retrieve", "verify", "verdict", "claim"];
const STEP_LABELS: Record<StepKey, string> = {
  extract: "Extract",
  retrieve: "Search",
  verify: "Verify",
  verdict: "Verdict",
  claim: "Claim Kit",
};
const STEP_HINTS: Record<StepKey, string> = {
  extract: "brand · product · model · lot",
  retrieve: "CPSC · openFDA · NHTSA · Tavily",
  verify: "evidence & citations",
  verdict: "RECALLED / CHECK DETAILS / NOT FOUND",
  claim: "email · checklist · .ics",
};

function initialSteps(): StepState {
  return {
    extract: { status: "pending" },
    retrieve: { status: "pending" },
    verify: { status: "pending" },
    verdict: { status: "pending" },
    claim: { status: "pending" },
  };
}

interface WatchItem {
  key: string;
  title: string;
  fields: Partial<FieldValues>;
  verdict: string;
  recallId: string;
  savedAt: string;
  isNew?: boolean;
}

const WATCH_KEY = "recallradar.watchlist.v1";

function watchKeyFrom(f: Partial<FieldValues>): string {
  return [f.brand, f.product_name, f.model, f.vehicle_make, f.vehicle_model, f.vehicle_year]
    .map((x) => (x || "").toLowerCase().trim())
    .join("|");
}

function resizeImageFile(file: File, maxDim = 1400, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("Could not decode that image."));
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return reject(new Error("Canvas is unavailable."));
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, w, h);
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.src = String(reader.result || "");
    };
    reader.readAsDataURL(file);
  });
}

async function urlToDataUrl(url: string): Promise<string | null> {
  try {
    const res = await fetch(url);
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(String(fr.result || ""));
      fr.onerror = () => reject(new Error("read failed"));
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function TextTile({ tile }: { tile: SampleTile }) {
  return (
    <div className="label-tile">
      <div className="lt-kicker">{tile.kicker}</div>
      <div className="lt-big">{tile.big}</div>
      <div className="lt-rows">
        {tile.rows.map((r, i) => (
          <span key={i}>{r}</span>
        ))}
      </div>
    </div>
  );
}

export function Scanner({ samples, cleanSample, connected, model, host }: Props) {
  const [mode, setMode] = useState<"idle" | "scanning" | "done" | "error">("idle");
  const [steps, setSteps] = useState<StepState>(initialSteps);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [activeTitle, setActiveTitle] = useState("");
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [photo, setPhoto] = useState<{ dataUrl: string; name: string } | null>(null);
  const [fields, setFields] = useState<FieldValues>(EMPTY_FIELD_VALUES);
  const [showFields, setShowFields] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [watchlist, setWatchlist] = useState<WatchItem[]>([]);
  const [watchLoaded, setWatchLoaded] = useState(false);
  const [lastSavedKey, setLastSavedKey] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const runIdRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(WATCH_KEY);
      if (raw) setWatchlist(JSON.parse(raw) as WatchItem[]);
    } catch {
      /* ignore */
    }
    setWatchLoaded(true);
  }, []);

  useEffect(() => {
    if (!watchLoaded) return;
    try {
      localStorage.setItem(WATCH_KEY, JSON.stringify(watchlist));
    } catch {
      /* ignore */
    }
  }, [watchlist, watchLoaded]);

  useEffect(() => {
    if (mode === "scanning") {
      const t = window.setTimeout(() => stageRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }), 80);
      return () => window.clearTimeout(t);
    }
  }, [mode]);

  const applyEvent = useCallback((ev: ScanEvent, runId: number) => {
    if (runId !== runIdRef.current) return;
    if (ev.type === "step") {
      setSteps((prev) => {
        const next = { ...prev };
        next[ev.step] =
          ev.status === "start"
            ? { status: "active", detail: ev.detail }
            : { status: "done", detail: ev.detail, ms: ev.ms };
        return next;
      });
    } else if (ev.type === "result") {
      setResult(ev.result);
      setMode("done");
      const key = watchKeyFrom(toFieldValues(ev.result.extracted));
      setWatchlist((prev) => {
        if (!prev.some((w) => w.key === key)) return prev;
        return prev.map((w) =>
          w.key === key
            ? {
                ...w,
                verdict: ev.result.verdict.verdict,
                recallId: ev.result.verdict.recallId,
                isNew: w.verdict !== "RECALLED" && ev.result.verdict.verdict === "RECALLED" ? true : w.isNew,
              }
            : w,
        );
      });
    } else if (ev.type === "error") {
      setError(ev.message);
      setMode("error");
    }
  }, []);

  const startScan = useCallback(
    async (
      payload: { sampleId?: string; imageDataUrl?: string | null; fields?: Record<string, string> },
      meta: { title: string; preview?: string | null },
    ) => {
      const runId = ++runIdRef.current;
      setSteps(initialSteps());
      setResult(null);
      setError(null);
      setMode("scanning");
      setActiveTitle(meta.title || "Product check");
      setPhotoPreview(meta.preview ?? null);
      setLastSavedKey(null);
      try {
        const res = await fetch("/api/scan", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });
        if (!res.ok || !res.body) {
          let msg = `Request failed (${res.status}).`;
          try {
            const j = (await res.json()) as { error?: string };
            if (j?.error) msg = j.error;
          } catch {
            /* ignore */
          }
          throw new Error(msg);
        }
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let idx: number;
          while ((idx = buf.indexOf("\n\n")) !== -1) {
            const block = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            for (const line of block.split("\n")) {
              if (!line.startsWith("data: ")) continue;
              try {
                const ev = JSON.parse(line.slice(6)) as ScanEvent;
                applyEvent(ev, runId);
              } catch {
                /* ignore malformed chunk */
              }
            }
          }
        }
      } catch (e) {
        if (runId !== runIdRef.current) return;
        setError(e instanceof Error ? e.message : "The check failed. Please try again.");
        setMode("error");
      }
    },
    [applyEvent],
  );

  function onSampleClick(s: SampleMeta) {
    if (mode === "scanning") return;
    startScan({ sampleId: s.id }, { title: s.title, preview: s.image });
  }

  async function onFilePicked(file: File | undefined | null) {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please choose an image file (JPG, PNG or WebP).");
      return;
    }
    try {
      const dataUrl = await resizeImageFile(file);
      setPhoto({ dataUrl, name: file.name });
      setShowFields(true);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read that image.");
    }
  }

  function submitPanel() {
    if (mode === "scanning") return;
    const cleaned = cleanFieldValues(fields);
    const title = [fields.brand, fields.product_name, fields.vehicle_make, fields.vehicle_model].filter(Boolean).join(" ") || photo?.name || "Product check";
    if (photo) {
      startScan(
        connected ? { imageDataUrl: photo.dataUrl, fields: cleaned } : { fields: cleaned },
        { title, preview: photo.dataUrl },
      );
    } else {
      startScan({ fields: cleaned }, { title, preview: null });
    }
  }

  async function onRecheck(values: FieldValues) {
    const cleaned = cleanFieldValues(values) as Record<string, string>;
    const payload: { fields: Record<string, string>; imageDataUrl?: string | null } = { fields: cleaned };
    if (connected) {
      if (photo?.dataUrl) {
        payload.imageDataUrl = photo.dataUrl;
      } else if (result?.input.sampleId) {
        const s = samples.find((x) => x.id === result.input.sampleId);
        if (s?.image) {
          const d = await urlToDataUrl(s.image);
          if (d) payload.imageDataUrl = d;
        }
      }
    }
    const title = [values.brand, values.product_name, values.vehicle_make, values.vehicle_model].filter(Boolean).join(" ") || activeTitle;
    startScan(payload, { title, preview: photoPreview });
  }

  function onNewCheck() {
    runIdRef.current += 1;
    setMode("idle");
    setResult(null);
    setError(null);
    setSteps(initialSteps());
    setPhoto(null);
    setPhotoPreview(null);
    setFields(EMPTY_FIELD_VALUES);
    setShowFields(false);
    setActiveTitle("");
    setLastSavedKey(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function saveWatch(res: ScanResult) {
    const fv = toFieldValues(res.extracted);
    const key = watchKeyFrom(fv);
    const item: WatchItem = {
      key,
      title: res.input.title || [fv.brand, fv.product_name].filter(Boolean).join(" ") || "Product",
      fields: cleanFieldValues(fv),
      verdict: res.verdict.verdict,
      recallId: res.verdict.recallId,
      savedAt: new Date().toISOString(),
      isNew: false,
    };
    setWatchlist((prev) => [item, ...prev.filter((w) => w.key !== key)].slice(0, 8));
    setLastSavedKey(key);
  }

  function recheckWatch(item: WatchItem) {
    if (mode === "scanning") return;
    startScan({ fields: item.fields as Record<string, string> }, { title: item.title, preview: null });
  }

  function removeWatch(key: string) {
    setWatchlist((prev) => prev.filter((w) => w.key !== key));
  }

  const canSubmit = photo ? connected || hasAnyField(fields) : hasAnyField(fields);
  const scanning = mode === "scanning";

  return (
    <>
      {/* ───────────────────────── HERO ───────────────────────── */}
      <section className="hero">
        <div className="wrap hero-grid">
          <div>
            <div className="kicker">Nebius AI Builder Hackathon · 2027</div>
            <h1 className="hero-title">
              <span>Snap the label.</span>
              <span>Know the recall.</span>
              <span>
                <em>Claim the refund.</em>
              </span>
            </h1>
            <p className="hero-lead">
              Most recalled products in your home look exactly like everything else in the drawer. Photograph the label:{" "}
              <b>NVIDIA Nemotron 3.5 Super VL</b> reads the brand, model and lot code, RecallRadar checks the official{" "}
              <b>CPSC, openFDA and NHTSA</b> recall records plus live <b>Tavily</b> search — and hands you a verdict with the
              claim email, checklist and calendar reminder to get your money back.
            </p>
            <div className="hero-meta">
              <span>
                <b>Official data</b> CPSC · openFDA · NHTSA
              </span>
              <span>
                <b>Grounding</b> Tavily Search
              </span>
              <span>
                <b>Model</b> {model} on {host}
              </span>
            </div>
          </div>

          <div className="panel" id="check">
            <div className="panel-head">
              <div className="panel-title">Check a product</div>
              <div className="panel-note">No account · photos stay in your browser</div>
            </div>

            {!photo ? (
              <label
                className={`dropzone ${dragOver ? "drag" : ""}`}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer?.files?.[0];
                  void onFilePicked(f);
                }}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  aria-label="Upload a photo of the product label"
                  onChange={(e) => {
                    void onFilePicked(e.target.files?.[0]);
                    e.currentTarget.value = "";
                  }}
                />
                <UploadIcon className="drop-icon" />
                <span className="drop-main">Drop a photo of the label</span>
                <span className="drop-sub">or click to choose a file</span>
                <span className="drop-fine">JPG · PNG · resized in your browser · never stored</span>
              </label>
            ) : (
              <div className="photo-preview">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={photo.dataUrl} alt="Selected label photo" />
                <div className="photo-preview-info">
                  <div className="photo-preview-name">{photo.name}</div>
                  <div className="photo-preview-note">
                    {connected
                      ? "Nemotron 3.5 Super VL will read this label when you run the check."
                      : "Demo mode — photos are not read until NEBIUS_API_KEY is connected. Type the label fields below, or pick a sample."}
                  </div>
                </div>
                <button type="button" className="icon-btn" aria-label="Remove photo" onClick={() => setPhoto(null)}>
                  <CloseIcon />
                </button>
              </div>
            )}

            {!photo && !showFields && (
              <div className="panel-actions">
                <button type="button" className="link-btn" onClick={() => setShowFields(true)}>
                  No photo? Type the brand &amp; model instead →
                </button>
              </div>
            )}

            {(photo || showFields) && (
              <>
                <div className="divider-row">label fields</div>
                <FieldsEditor values={fields} onChange={setFields} idPrefix="panel" />
                <div className="panel-actions">
                  <button type="button" className="btn" onClick={submitPanel} disabled={scanning || !canSubmit}>
                    {photo && connected ? "Read label & check" : "Check this product"} <ArrowRight />
                  </button>
                  {!photo && (
                    <button type="button" className="link-btn" onClick={() => setShowFields(false)}>
                      Cancel
                    </button>
                  )}
                  <span className="panel-note">{scanning ? "working…" : "~2–4 s"}</span>
                </div>
                {photo && !connected && !hasAnyField(fields) && (
                  <p className="panel-hint">
                    <b>Demo mode.</b> Add at least a brand or model to run the check — or pick a sample below to see cached
                    vision extraction.
                  </p>
                )}
              </>
            )}

            {!connected && (
              <p className="panel-hint">
                <b>Demo mode.</b> Sample photos use a cached vision reading and judging is rule-based. Connect{" "}
                <span className="mono">NEBIUS_API_KEY</span> and the same pipeline runs live Nemotron extraction and judgment.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* ───────────────────────── SAMPLE GALLERY ───────────────────────── */}
      <section className="gallery" id="samples">
        <div className="wrap">
          <div className="section-head">
            <div>
              <h2 className="section-title">
                Real recalls, <em>one click</em>
              </h2>
              <p className="section-sub">
                Recent official recall records from CPSC, openFDA and NHTSA. Pick one and watch the agent read the label, query the
                databases and verify its citations — no photo needed.
              </p>
            </div>
          </div>

          <div className="gallery-grid">
            {samples.map((s) => (
              <button
                key={s.id}
                type="button"
                className="sample-card"
                onClick={() => onSampleClick(s)}
                disabled={scanning}
                aria-label={`Check sample: ${s.title}`}
              >
                <div className="sample-thumb">
                  {s.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={s.image} alt={s.imageAlt} loading="lazy" />
                  ) : s.tile ? (
                    <TextTile tile={s.tile} />
                  ) : null}
                </div>
                <div className="sample-meta">
                  <span>
                    {s.source}
                    {s.recallNumber ? ` · ${s.recallNumber}` : ""}
                  </span>
                  <span>{s.recallDate ? fmtDate(s.recallDate) : ""}</span>
                </div>
                <div className="sample-title">{s.title}</div>
                <div className="sample-blurb">{s.blurb}</div>
              </button>
            ))}
          </div>

          <div className="gallery-foot">
            <span>Looking for the NOT FOUND path?</span>
            {cleanSample && (
              <button type="button" className="link-btn" onClick={() => onSampleClick(cleanSample)} disabled={scanning}>
                Try a product that isn’t on any recall list →
              </button>
            )}
          </div>

          {watchlist.length > 0 && (
            <div className="watchlist">
              <div className="watchlist-head">
                <span className="kit-label">Watchlist</span>
                <span className="panel-note">saved in this browser · re-check to see new recalls</span>
              </div>
              <ul>
                {watchlist.map((w) => (
                  <li key={w.key} className="watch-item">
                    <div className="watch-info">
                      <b>{w.title}</b>
                      <span className="mono">
                        {w.verdict || "unchecked"}
                        {w.recallId ? ` · ${w.recallId}` : ""}
                        {w.isNew ? " · NEW RECALL" : ""}
                      </span>
                    </div>
                    <div className="watch-actions">
                      <button type="button" className="btn small ghost" onClick={() => recheckWatch(w)} disabled={scanning}>
                        Re-check
                      </button>
                      <button type="button" className="icon-btn" aria-label={`Remove ${w.title} from watchlist`} onClick={() => removeWatch(w.key)}>
                        <CloseIcon />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* ───────────────────────── SCAN STAGE ───────────────────────── */}
      {mode !== "idle" && (
        <section className="stage" id="scan" ref={stageRef} aria-live="polite">
          <div className="wrap">
            <div className="stage-head">
              <div>
                <div className="stage-kicker">
                  {scanning ? "Checking…" : mode === "error" ? "Check failed" : "Check result"}
                  {result ? ` · ${result.diagnostics.totalMs} ms` : ""}
                </div>
                <h2 className="stage-title">{activeTitle || "Product check"}</h2>
              </div>
              <div className="stage-actions">
                <button type="button" className="btn ghost small" onClick={onNewCheck}>
                  New check
                </button>
              </div>
            </div>

            <div className="timeline">
              {STEP_ORDER.map((k, i) => (
                <div className="tl-step" data-status={steps[k].status} key={k}>
                  <div className="tl-num">
                    {String(i + 1).padStart(2, "0")}
                    {steps[k].status === "done" && <CheckIcon className="tl-check" style={{ width: 11, height: 11 }} />}
                  </div>
                  <div className="tl-label">{STEP_LABELS[k]}</div>
                  <div className="tl-detail">{steps[k].detail || STEP_HINTS[k]}</div>
                  {typeof steps[k].ms === "number" && <div className="tl-ms">{steps[k].ms} ms</div>}
                </div>
              ))}
            </div>

            {error && <div className="scan-error">{error}</div>}

            {scanning && !error && (
              <p className="kit-note" style={{ marginBottom: 20 }}>
                Working — reading the label, querying CPSC, openFDA, NHTSA and Tavily in parallel, then verifying every citation.
              </p>
            )}

            {result && (
              <ResultView
                result={result}
                photoPreview={photoPreview}
                saved={lastSavedKey === watchKeyFrom(toFieldValues(result.extracted))}
                onRecheck={onRecheck}
                onNewCheck={onNewCheck}
                onSaveWatch={saveWatch}
              />
            )}
          </div>
        </section>
      )}
    </>
  );
}
