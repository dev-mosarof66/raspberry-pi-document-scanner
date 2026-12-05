import { connection } from "next/server";
import { listJobs } from "@/lib/job-store";

/** GET → { jobs } newest first (in-memory, last 50). */
export async function GET() {
  await connection();
  return Response.json({ jobs: listJobs() });
}
