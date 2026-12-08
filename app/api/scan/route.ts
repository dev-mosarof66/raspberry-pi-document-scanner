import { after } from "next/server";
import { GEMINI_MODEL } from "@/lib/gemini";
import { createJob, ensureJobsLoaded, flushJobWrites, setStage } from "@/lib/job-store";
import { runScanJob } from "@/lib/pipeline";
import { getActiveSchema, listSchemas } from "@/lib/schema-store";
import { currentUser } from "@/lib/auth";
import { keyFromRequest, workspaceForKey } from "@/lib/device-keys";

const MAX_BYTES = 15 * 1024 * 1024;

// Background processing runs inside this request's lifetime (see `after`).
export const maxDuration = 300;

/**
 * Authenticate with a device key (Authorization: Bearer folio_…, created on the
 * Devices screen) or, from the dashboard, the session cookie. The scan goes to
 * that key's (or person's) workspace.
 *
 * POST multipart/form-data:
 *   image     the captured page (image/* or application/pdf), required
 *   deviceId  name of the device that captured it, optional
 *   schema    extraction schema id or name, optional (defaults to the active schema)
 *
 * Responds 202 immediately with { jobId, job }. Follow progress on
 * GET /api/jobs/stream (live) or GET /api/jobs/{jobId}.
 */
export async function POST(request: Request) {
  const key = keyFromRequest(request);
  const device = key ? await workspaceForKey(key) : null;
  if (key && !device) return Response.json({ error: "That device key is invalid or has been revoked." }, { status: 401 });
  const workspaceId = device?.workspaceId ?? (await currentUser())?.workspaceId;
  if (!workspaceId) {
    return Response.json({ error: 'Send a device key as "Authorization: Bearer <key>". Create one on the Devices screen.' }, { status: 401 });
  }
  await ensureJobsLoaded();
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
  const deviceId = (typeof deviceField === "string" && deviceField.trim().slice(0, 64)) || device?.keyName || "Unknown device";

  const schemaField = form?.get("schema");
  const wanted = typeof schemaField === "string" ? schemaField.trim().toLowerCase() : "";
  const schema = wanted
    ? (await listSchemas(workspaceId)).schemas.find(s => s.id === wanted || s.name.toLowerCase() === wanted)
    : await getActiveSchema(workspaceId);
  if (!schema) {
    return Response.json({ error: `Unknown schema: ${String(schemaField).slice(0, 60)}` }, { status: 400 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());

  const job = createJob({
    workspaceId,
    deviceId,
    fileName: file.name || "capture",
    mimeType: file.type,
    sizeBytes: file.size,
    model: GEMINI_MODEL,
    schema: { id: schema.id, name: schema.name },
  });
  setStage(job.id, "received", "done", `${Math.round(file.size / 1024)} KB from ${deviceId}`);

  // Also wait for the database writes: the instance can be frozen as soon as this returns,
  // and other instances (the dashboard's live stream) only see what reached the database.
  after(async () => {
    await runScanJob(job.id, bytes);
    await flushJobWrites();
  });

  return Response.json({ jobId: job.id, job }, { status: 202, headers: { Location: `/api/jobs/${job.id}` } });
}
