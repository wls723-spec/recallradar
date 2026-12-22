import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter/index.css";
import "@fontsource-variable/jetbrains-mono/index.css";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "RecallRadar — Snap the label. Know the recall. Claim the refund.",
  description:
    "Photograph a product label. NVIDIA Nemotron 3.5 Super VL (Nebius Token Factory) reads the brand, model and lot code, checks CPSC, openFDA and NHTSA with live Tavily search, and gives you a verdict plus a ready-to-send claim kit.",
  keywords: ["recall", "CPSC", "openFDA", "NHTSA", "consumer safety", "Nemotron", "Nebius Token Factory", "Tavily"],
  openGraph: {
    title: "RecallRadar — Snap the label. Know the recall. Claim the refund.",
    description:
      "Snapshot a label, get an official recall verdict, and walk away with the claim email, checklist and reminder to get your money back.",
    type: "website",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#f3f0e8",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
