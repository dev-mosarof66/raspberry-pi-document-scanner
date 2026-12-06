import { deleteScan } from "@/lib/cloudinary";
import { ensureJobsLoaded, getJob, removeJob } from "@/lib/job-store";
import { requireUser } from "@/lib/auth";

export async function GET(_request: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const { id } = await ctx.params;
  const job = getJob(id, user.workspaceId);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
  return Response.json({ job });
}

/**
 * DELETE → 200 { deleted, warning? }. Removes the scan and its stored image.
 * Refused while the scan is still processing, so a running pipeline never writes to a deleted job.
 */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/jobs/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const { id } = await ctx.params;
  const job = getJob(id, user.workspaceId);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });
  if (job.status === "processing") {
    return Response.json({ error: "This scan is still processing. Delete it once it finishes." }, { status: 409 });
  }

  let warning: string | undefined;
  if (job.image) {
    try {
      await deleteScan(job.image.publicId);
    } catch (err) {
      console.error(`[delete ${id}] Cloudinary delete failed:`, err);
      warning = "The scan was removed, but its stored image could not be deleted from Cloudinary.";
    }
  }
  removeJob(id);
  return Response.json({ deleted: id, warning });
}
