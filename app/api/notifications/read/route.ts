import { requireUser } from "@/lib/auth";
import { ensureNotifications, listNotifications, markRead } from "@/lib/notification-store";

/** POST { ids?: string[] } → { unread }. Without ids, marks everything read. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureNotifications(user.workspaceId);
  const body = await request.json().catch(() => ({}));
  const ids = Array.isArray(body?.ids) ? body.ids.filter((id: unknown): id is string => typeof id === "string").slice(0, 200) : undefined;
  markRead(user.workspaceId, ids);
  return Response.json({ unread: listNotifications(user.workspaceId).unread });
}
