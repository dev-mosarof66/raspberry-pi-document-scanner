import { getJob, updateJob } from "@/lib/job-store";
import { parseRecipients, sendDocumentEmail } from "@/lib/mailer";

export const maxDuration = 60;

/** POST { to: "a@x.com, b@y.com", subject?, note? } → 200 { sent } and emails the generated document. */
export async function POST(request: Request, ctx: RouteContext<"/api/jobs/[id]/email">) {
  const { id } = await ctx.params;
  const job = getJob(id);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
  if (job.status !== "completed" || !job.document) {
    return Response.json({ error: "Only completed documents can be emailed." }, { status: 409 });
  }

  let body: { to?: unknown; subject?: unknown; note?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Send a JSON body." }, { status: 400 });
  }

  let to: string[];
  try {
    to = parseRecipients(body.to);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
  const subject = typeof body.subject === "string" ? body.subject.slice(0, 200) : undefined;
  const note = typeof body.note === "string" ? body.note.slice(0, 5000) : undefined;

  try {
    const sent = await sendDocumentEmail(job, { to, subject, note });
    updateJob(id, { lastEmail: { to: sent.accepted, sentAt: Date.now() } });
    return Response.json({ sent });
  } catch (err) {
    console.error(`[email ${id}] send failed:`, err);
    return Response.json({ error: err instanceof Error ? err.message : "Email could not be sent." }, { status: 502 });
  }
}
