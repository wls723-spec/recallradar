import { HowItWorks } from "@/components/HowItWorks";
import { Scanner } from "@/components/Scanner";
import { SiteFooter } from "@/components/SiteFooter";
import { SiteHeader } from "@/components/SiteHeader";
import { cpscIndexMeta } from "@/lib/cpsc";
import { nemotronConfig } from "@/lib/nemotron";
import { CLEAN_SAMPLE, GALLERY_SAMPLES, sampleMeta } from "@/lib/samples";

export const dynamic = "force-dynamic";

export default function Page() {
  const cfg = nemotronConfig();
  const indexMeta = cpscIndexMeta();
  const samples = GALLERY_SAMPLES.map(sampleMeta);
  const cleanSample = CLEAN_SAMPLE ? sampleMeta(CLEAN_SAMPLE) : null;

  return (
    <>
      <SiteHeader connected={cfg.connected} />
      <main>
        <Scanner
          samples={samples}
          cleanSample={cleanSample}
          connected={cfg.connected}
          model={cfg.model}
          host={cfg.host}
          tavilyConnected={Boolean(process.env.TAVILY_API_KEY)}
          indexMeta={indexMeta}
        />
        <HowItWorks connected={cfg.connected} model={cfg.model} host={cfg.host} indexMeta={indexMeta} />
      </main>
      <SiteFooter />
    </>
  );
}
