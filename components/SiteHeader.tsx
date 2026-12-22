import Link from "next/link";
import { RadarMark } from "./icons";

export function SiteHeader({ connected }: { connected: boolean }) {
  return (
    <header className="rr-header">
      <div className="wrap rr-header-in">
        <Link href="/" className="brand" aria-label="RecallRadar home">
          <RadarMark className="brand-mark" />
          RecallRadar
          <small>consumer safety agent</small>
        </Link>
        <nav className="rr-nav" aria-label="Primary">
          <a href="#samples">Sample recalls</a>
          <a href="#how">How it works</a>
          <a href="#data">Data sources</a>
          <a href="https://github.com/wls723-spec/recallradar" target="_blank" rel="noreferrer">
            GitHub ↗
          </a>
        </nav>
        <span className="rr-status" title="Current inference mode">
          <span className={`status-dot ${connected ? "" : "demo"}`} />
          {connected ? "Nemotron 3.5 Super VL · live" : "Nemotron · demo mode (key pending)"}
        </span>
      </div>
    </header>
  );
}
