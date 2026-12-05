import { connection } from "next/server";
import { listJobs, subscribeJobs } from "@/lib/job-store";

/**
 * Server-Sent Events. Sends `snapshot` ({ jobs }) on connect, then a `job`
 * event with the full job every time one changes.
 */
export async function GET(request: Request) {
  await connection();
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
      send("snapshot", { jobs: listJobs() });
      const unsubscribe = subscribeJobs(job => send("job", job));
      const keepAlive = setInterval(() => write(": ping\n\n"), 15_000);

      cleanup = () => {
        cleanup = () => {};
        unsubscribe();
        clearInterval(keepAlive);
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
