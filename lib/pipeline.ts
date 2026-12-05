import "server-only";
import { uploadScan } from "./cloudinary";
import { extractDocumentText, generateDocument } from "./gemini";
import { freshStages, getJob, setStage, updateJob } from "./job-store";
import type { GeneratedDocument, StageKey } from "./scan-jobs";

function message(err: unknown) {
  if (err instanceof Error) {
    // Gemini errors carry a JSON body; surface just its message.
    const m = err.message.match(/"message":\s*"([^"]+)"/);
    return m ? m[1] : err.message;
  }
  return String(err);
}

/** Check Gemini's output against the document shape before showing it to anyone. */
export function validateDocument(raw: unknown): GeneratedDocument {
  if (!raw || typeof raw !== "object") throw new Error("Output is not a JSON object");
  const o = raw as Record<string, unknown>;
  const str = (key: string, required = true) => {
    const v = o[key];
    if (typeof v !== "string" || (required && !v.trim())) throw new Error(`"${key}" is missing or not text`);
    return v.trim();
  };
  if (!Array.isArray(o.fields)) throw new Error('"fields" is not a list');
  const fields = o.fields
    .filter((f): f is { label: string; value: string } =>
      !!f && typeof f === "object" && typeof f.label === "string" && typeof f.value === "string")
    .map(f => ({ label: f.label.trim(), value: f.value.trim() }))
    .filter(f => f.label && f.value);
  return {
    documentType: str("documentType"),
    title: str("title"),
    language: str("language", false) || "Unknown",
    summary: str("summary", false),
    fields,
  };
}

/**
 * Run one scan job end to end, reporting each stage to the job store as it
 * goes. Never throws: failures are recorded on the job.
 */
export async function runScanJob(jobId: string, bytes: Uint8Array) {
  const job = getJob(jobId);
  if (!job) return;
  let current: StageKey = "ocr";

  // Storage and text extraction run in parallel; storage failing is a warning, not a failure.
  const storing = (async () => {
    if (job.image) {
      setStage(jobId, "stored", "done", "Using the image stored on the first attempt");
      return;
    }
    setStage(jobId, "stored", "running");
    try {
      const image = await uploadScan(bytes);
      updateJob(jobId, { image });
      setStage(jobId, "stored", "done", `${image.format.toUpperCase()} · ${Math.round(image.bytes / 1024)} KB`);
    } catch (err) {
      console.error(`[scan ${jobId}] Cloudinary upload failed:`, err);
      setStage(jobId, "stored", "failed", message(err));
      updateJob(jobId, { warning: "The image could not be stored, so this job can't be retried." });
    }
  })();

  try {
    setStage(jobId, "ocr", "running", job.model);
    const text = await extractDocumentText(bytes, job.mimeType);
    if (!text.trim()) throw new Error("No text was found in the image");
    updateJob(jobId, { text });
    setStage(jobId, "ocr", "done", `${text.trim().split(/\s+/).length} words`);

    current = "generate";
    setStage(jobId, "generate", "running", job.model);
    const raw = await generateDocument(text);
    setStage(jobId, "generate", "done");

    current = "validate";
    setStage(jobId, "validate", "running");
    const document = validateDocument(raw);
    updateJob(jobId, { document });
    setStage(jobId, "validate", "done", `${document.documentType} · ${document.fields.length} fields`);

    await storing;
    setStage(jobId, "completed", "done");
    updateJob(jobId, { status: "completed", finishedAt: Date.now() });
  } catch (err) {
    console.error(`[scan ${jobId}] ${current} failed:`, err);
    setStage(jobId, current, "failed", message(err));
    await storing; // so a retry can use the stored image
    updateJob(jobId, { status: "failed", error: message(err), finishedAt: Date.now() });
  }
}

/** Re-run a failed job from its stored image. Throws if the job can't be retried. */
export async function retryScanJob(jobId: string): Promise<() => Promise<void>> {
  const job = getJob(jobId);
  if (!job) throw new Error("Job not found");
  if (job.status !== "failed") throw new Error("Only failed jobs can be retried");
  if (!job.image) throw new Error("The original image was not stored, so this job can't be retried");

  const res = await fetch(job.image.url);
  if (!res.ok) throw new Error(`Could not download the stored image (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());

  const stages = freshStages();
  stages[0] = { ...job.stages[0] };
  updateJob(jobId, {
    status: "processing",
    retryCount: job.retryCount + 1,
    stages,
    error: undefined,
    warning: undefined,
    text: undefined,
    document: undefined,
    finishedAt: undefined,
  });
  return () => runScanJob(jobId, bytes);
}
