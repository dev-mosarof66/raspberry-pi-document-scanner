import { after } from "next/server";
import { ensureJobsLoaded, flushJobWrites, getJob } from "@/lib/job-store";
import { retryScanJob } from "@/lib/pipeline";
import { requireUser } from "@/lib/auth";

export const maxDuration = 300;

/** POST → 202 { job } and re-runs a failed job from its stored image. */
export async function POST(_request: Request, ctx: RouteContext<"/api/jobs/[id]/retry">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const { id } = await ctx.params;
  if (!getJob(id, user.workspaceId)) return Response.json({ error: "Job not found." }, { status: 404 });

  try {
    const run = await retryScanJob(id);
    after(async () => {
      await run();
      await flushJobWrites(); // the instance may be frozen once this returns
    });
    return Response.json({ job: getJob(id, user.workspaceId) }, { status: 202 });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Retry failed." }, { status: 409 });
  }
}
