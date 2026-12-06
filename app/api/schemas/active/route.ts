import { setActiveSchema } from "@/lib/schema-store";
import { requireUser } from "@/lib/auth";

/** POST { id } → { activeId }. New scans use this schema unless the device asks for another. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const body = await request.json().catch(() => null);
  const id = typeof body?.id === "string" ? body.id : "";
  if (!(await setActiveSchema(user.workspaceId, id))) return Response.json({ error: "Schema not found." }, { status: 404 });
  return Response.json({ activeId: id });
}
