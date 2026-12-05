import { after } from "next/server";
import { GEMINI_MODEL } from "@/lib/gemini";
import { createJob, setStage } from "@/lib/job-store";
import { runScanJob } from "@/lib/pipeline";

const MAX_BYTES = 15 * 1024 * 1024;

// Background processing runs inside this request's lifetime (see `after`).
export const maxDuration = 300;

/**
 * POST multipart/form-data:
 *   image     the captured page (image/* or application/pdf), required
 *   deviceId  name of the device that captured it, optional
 *
 * Responds 202 immediately with { jobId, job }. Follow progress on
 * GET /api/jobs/stream (live) or GET /api/jobs/{jobId}.
 */
export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  const file = form?.get("image");

  if (!(file instanceof File)) {
    return Response.json({ error: "Send an image in the 'image' form field." }, { status: 400 });
  }
  if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
    return Response.json({ error: `Unsupported file type: ${file.type || "unknown"}` }, { status: 415 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "File is larger than 15 MB." }, { status: 413 });
  }

  const deviceField = form?.get("deviceId");
  const deviceId = (typeof deviceField === "string" && deviceField.trim().slice(0, 64)) || "Unknown device";
  const bytes = new Uint8Array(await file.arrayBuffer());

  const job = createJob({
    deviceId,
    fileName: file.name || "capture",
    mimeType: file.type,
    sizeBytes: file.size,
    model: GEMINI_MODEL,
  });
  setStage(job.id, "received", "done", `${Math.round(file.size / 1024)} KB from ${deviceId}`);

  after(() => runScanJob(job.id, bytes));

  return Response.json({ jobId: job.id, job }, { status: 202, headers: { Location: `/api/jobs/${job.id}` } });
}
