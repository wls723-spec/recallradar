"use client";

import { useState } from "react";
import type { ScanResult } from "@/lib/types";
import { ArrowUpRight, CalendarIcon, CheckIcon, CopyIcon } from "./icons";

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  async function copy(text: string, key: string) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setCopied(key);
      window.setTimeout(() => setCopied((c) => (c === key ? null : c)), 1800);
    } catch {
      setCopied(null);
    }
  }
  return { copied, copy };
}

export function ClaimKit({ result }: { result: ScanResult }) {
  const { copied, copy } = useCopy();
  const kit = result.claimKit;
  const v = result.verdict;
  const best = result.candidates.find((c) => c.source !== "Tavily" && (c.id === v.recallId || c.url === v.recallId)) || result.candidates.find((c) => c.source !== "Tavily") || null;
  const officialUrl = best?.url || kit.claimUrl || "";

  function downloadIcs() {
    const blob = new Blob([kit.icsContent], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = kit.icsFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const mailtoHref = kit.emailTo
    ? `mailto:${encodeURIComponent(kit.emailTo)}?subject=${encodeURIComponent(kit.emailSubject)}&body=${encodeURIComponent(kit.emailBody)}`
    : "";

  if (v.verdict === "NOT FOUND") {
    return (
      <section className="kit" aria-labelledby="kit-title">
        <div className="kit-head">
          <div>
            <h3 className="kit-title" id="kit-title">
              Watchlist <em>kit</em>
            </h3>
            <p className="kit-sub">No recall matched today — here is how to keep watching this product.</p>
          </div>
        </div>
        <div className="kit-grid" style={{ gridTemplateColumns: "1fr 1fr" }}>
          <div className="kit-box">
            <div className="kit-box-head">
              <span className="kit-label">What to do next</span>
            </div>
            <ul className="check-list">
              {kit.checklist.map((item, i) => (
                <li key={i}>{item}</li>
              ))}
            </ul>
          </div>
          <div className="kit-box">
            <div className="kit-box-head">
              <span className="kit-label">Reminder &amp; official links</span>
            </div>
            <div className="kit-side">
              <button type="button" className="btn small ghost" onClick={downloadIcs}>
                <CalendarIcon /> Download .ics re-check reminder
              </button>
              <a className="btn small ghost" href="https://www.saferproducts.gov/" target="_blank" rel="noreferrer">
                Report a safety issue <ArrowUpRight />
              </a>
              <a className="btn small ghost" href="https://www.cpsc.gov/Newsroom/Subscribe" target="_blank" rel="noreferrer">
                CPSC recall alerts <ArrowUpRight />
              </a>
            </div>
            <p className="kit-note">
              The reminder is a standard .ics file you can add to any calendar (scheduled 30 days out) with a link back to the
              official sources.
            </p>
          </div>
        </div>
      </section>
    );
  }

  return (
    <section className="kit" aria-labelledby="kit-title">
      <div className="kit-head">
        <div>
          <h3 className="kit-title" id="kit-title">
            Claim <em>Kit</em>
          </h3>
          <p className="kit-sub">
            {v.verdict === "CHECK DETAILS"
              ? "Confirm your model code, then send this to the manufacturer."
              : "Everything you need to actually get the remedy."}
          </p>
        </div>
        {v.remedyOptions.length > 0 && (
          <div className="chips" style={{ marginTop: 0 }}>
            {v.remedyOptions.map((o) => (
              <span className="chip" key={o}>
                <span>remedy</span>
                <b>{o}</b>
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="kit-grid">
        <div className="kit-box email-box">
          <div className="kit-box-head">
            <span className="kit-label">01 · Email draft</span>
            <button type="button" className="btn small ghost" onClick={() => copy(`${kit.emailSubject}\n\n${kit.emailBody}`, "email")}>
              {copied === "email" ? <CheckIcon /> : <CopyIcon />}
              {copied === "email" ? "Copied" : "Copy"}
            </button>
          </div>
          <div className="kit-to">
            <span className="kit-label" style={{ marginRight: 6 }}>
              to
            </span>
            {kit.emailTo || "— use the official contact below"}
          </div>
          <div className="kit-subject">{kit.emailSubject}</div>
          <pre className="email-body">{kit.emailBody}</pre>
          <div className="kit-actions">
            {mailtoHref && (
              <a className="btn small" href={mailtoHref}>
                Open in mail app <ArrowUpRight />
              </a>
            )}
            <button type="button" className="btn small ghost" onClick={() => copy(kit.emailBody, "body")}>
              {copied === "body" ? <CheckIcon /> : <CopyIcon />}
              {copied === "body" ? "Copied" : "Copy body"}
            </button>
          </div>
        </div>

        <div className="kit-box">
          <div className="kit-box-head">
            <span className="kit-label">02 · Checklist</span>
          </div>
          <ul className="check-list">
            {kit.checklist.map((item, i) => (
              <li key={i}>{item}</li>
            ))}
          </ul>
        </div>

        <div className="kit-box">
          <div className="kit-box-head">
            <span className="kit-label">03 · Reminder &amp; links</span>
          </div>
          <div className="kit-side">
            {kit.claimUrl && (
              <a className="btn small" href={kit.claimUrl} target="_blank" rel="noreferrer">
                {kit.claimUrl.includes("api.fda.gov") ? "Official FDA record" : "Official remedy page"} <ArrowUpRight />
              </a>
            )}
            <button type="button" className="btn small ghost" onClick={downloadIcs}>
              <CalendarIcon /> Download .ics reminder
            </button>
            {officialUrl && officialUrl !== kit.claimUrl && (
              <a className="btn small ghost" href={officialUrl} target="_blank" rel="noreferrer">
                Official recall notice <ArrowUpRight />
              </a>
            )}
          </div>
          <p className="kit-note">
            The reminder is a standard .ics file (20 minutes, 2 days from now) with the recall number, remedy and the official
            link.
          </p>
        </div>
      </div>
    </section>
  );
}
