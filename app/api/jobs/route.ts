import { connection } from "next/server";
import { ensureJobsLoaded, listJobs } from "@/lib/job-store";
import { requireUser } from "@/lib/auth";

/** GET → { jobs } newest first (all saved scans). */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  await ensureJobsLoaded();
  return Response.json({ jobs: listJobs(user.workspaceId) });
}
