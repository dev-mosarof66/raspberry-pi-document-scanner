import { after } from "next/server";
import { requireUser } from "@/lib/auth";
import { deliverJob } from "@/lib/delivery";
import { ensureJobsLoaded, flushJobWrites, getJob } from "@/lib/job-store";

export const maxDuration = 120;

/** POST → 202 and emails a completed document again to every opted-in account. */
export async function POST(_request: Request, ctx: RouteContext<"/api/jobs/[id]/deliver">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const { id } = await ctx.params;
  const job = getJob(id, user.workspaceId);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
  if (job.status !== "completed" || !job.document) return Response.json({ error: "Only completed documents can be emailed." }, { status: 409 });
  if (job.delivery?.status === "sending") return Response.json({ error: "This document is already being emailed." }, { status: 409 });
  after(async () => {
    await deliverJob(id);
    await flushJobWrites(); // the instance may be frozen once this returns
  });
  return Response.json({ ok: true }, { status: 202 });
}
