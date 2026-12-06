import { connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureNotifications, listNotifications, subscribeNotifications } from "@/lib/notification-store";

/**
 * Server-Sent Events. Sends `snapshot` ({ items, unread }) on connect, then
 * `notification` with each new one and `read` ({ ids }) when some are marked read.
 */
export async function GET(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  await ensureNotifications(user.workspaceId);
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const write = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const send = (event: string, data: unknown) => write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

      write("retry: 3000\n\n");
      send("snapshot", listNotifications(user.workspaceId));
      const unsubscribe = subscribeNotifications(user.workspaceId, n => send("notification", n), ids => send("read", { ids }));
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
