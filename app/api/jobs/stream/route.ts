import { connection } from "next/server";
import { ensureJobsLoaded, jobWorkspace, listJobs, reconcileDeletions, subscribeJobs, subscribeRemovals, syncJobs } from "@/lib/job-store";
import { requireUser } from "@/lib/auth";

// Vercel ends a streaming response at maxDuration; EventSource then reconnects on its own (retry: 3000).
export const maxDuration = 300;

/** How often the stream looks for changes made by other server instances. */
const SYNC_MS = 2_000;
const RECONCILE_EVERY = 8; // × SYNC_MS: look for deletions every ~16 s

/**
 * Server-Sent Events. Sends `snapshot` ({ jobs }) on connect, then a `job`
 * event with the full job every time one changes, and `removed` ({ id }) when one is deleted.
 */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  await ensureJobsLoaded();
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup(); // stream already closed
        }
      };
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      write("retry: 3000\n\n");
      send("snapshot", { jobs: listJobs(user.workspaceId) });
      const unsubscribeJobs = subscribeJobs(job => { if (job.workspaceId === user.workspaceId) send("job", job); });
      const unsubscribeRemovals = subscribeRemovals(id => { if (jobWorkspace(id) === user.workspaceId) send("removed", { id }); });
      const keepAlive = setInterval(() => write(": ping\n\n"), 15_000);
      // Scans uploaded or processed in another server instance reach this one through the database.
      let ticks = 0;
      const poll = setInterval(() => {
        ticks += 1;
        void syncJobs();
        if (ticks % RECONCILE_EVERY === 0) void reconcileDeletions(user.workspaceId);
      }, SYNC_MS);

      cleanup = () => {
        cleanup = () => {};
        unsubscribeJobs();
        unsubscribeRemovals();
        clearInterval(keepAlive);
        clearInterval(poll);
        try {
          controller.close();
        } catch {}
      };
      request.signal.addEventListener("abort", () => cleanup());
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
