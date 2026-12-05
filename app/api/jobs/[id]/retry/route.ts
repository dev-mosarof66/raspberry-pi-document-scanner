import { after } from "next/server";
import { getJob } from "@/lib/job-store";
import { retryScanJob } from "@/lib/pipeline";

export const maxDuration = 300;

/** POST → 202 { job } and re-runs a failed job from its stored image. */
export async function POST(_request: Request, ctx: RouteContext<"/api/jobs/[id]/retry">) {
  const { id } = await ctx.params;
  if (!getJob(id)) return Response.json({ error: "Job not found." }, { status: 404 });

  try {
    const run = await retryScanJob(id);
    after(run);
    return Response.json({ job: getJob(id) }, { status: 202 });
  } catch (err) {
    return Response.json({ error: err instanceof Error ? err.message : "Retry failed." }, { status: 409 });
  }
}
