import { connection } from "next/server";
import { requireUser } from "@/lib/auth";
import { ensureNotifications, listNotifications } from "@/lib/notification-store";

/** GET → { items, unread }, newest first. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  await ensureNotifications(user.workspaceId);
  return Response.json(listNotifications(user.workspaceId));
}
