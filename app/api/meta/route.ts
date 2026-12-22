import { cpscIndexMeta } from "@/lib/cpsc";
import { nemotronConfig } from "@/lib/nemotron";
import { CLEAN_SAMPLE, GALLERY_SAMPLES, sampleMeta } from "@/lib/samples";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const cfg = nemotronConfig();
  return Response.json({
    ok: true,
    nemotron: cfg,
    tavily: { connected: Boolean(process.env.TAVILY_API_KEY) },
    cpsc: cpscIndexMeta(),
    samples: GALLERY_SAMPLES.map(sampleMeta),
    cleanSample: CLEAN_SAMPLE ? sampleMeta(CLEAN_SAMPLE) : null,
  });
}
