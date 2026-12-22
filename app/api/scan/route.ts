import { runScan, type ScanRequestPayload } from "@/lib/agent";
import { getSample } from "@/lib/samples";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Lightweight in-memory IP rate limit (per warm instance): 20 scans / minute.
const WINDOW_MS = 60_000;
const LIMIT = 20;
const buckets = new Map<string, { count: number; resetAt: number }>();

function rateLimited(ip: string): boolean {
  const now = Date.now();
  const b = buckets.get(ip);
  if (!b || now > b.resetAt) {
    buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  b.count += 1;
  return b.count > LIMIT;
}

function jsonError(status: number, error: string) {
  return new Response(JSON.stringify({ ok: false, error }), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8" },
  });
}

export async function POST(req: Request) {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  if (rateLimited(ip)) return jsonError(429, "Too many scans from this address — please wait a minute and try again.");

  let body: ScanRequestPayload;
  try {
    body = (await req.json()) as ScanRequestPayload;
  } catch {
    return jsonError(400, "Invalid JSON body.");
  }
  if (!body || typeof body !== "object") return jsonError(400, "Invalid request.");

  if (body.sampleId && !getSample(body.sampleId)) return jsonError(404, `Unknown sample: ${body.sampleId}`);
  if (body.imageDataUrl) {
    if (typeof body.imageDataUrl !== "string" || !/^data:image\/(png|jpeg|webp|gif);base64,/i.test(body.imageDataUrl)) {
      return jsonError(400, "imageDataUrl must be a base64 image data URL (png, jpeg, webp, gif).");
    }
    if (body.imageDataUrl.length > 8_500_000) return jsonError(413, "Image is too large (max ~6 MB after compression).");
  }
  if (!body.sampleId && !body.imageDataUrl && !body.fields) {
    return jsonError(400, "Provide a sampleId, an image, or label fields.");
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (ev: unknown) => {
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          /* client went away */
        }
      };
      try {
        await runScan(body, send);
      } catch (e) {
        send({ type: "error", message: e instanceof Error ? e.message : "Scan failed unexpectedly." });
      } finally {
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
