import { connection } from "next/server";
import { AuthError, requireUser } from "@/lib/auth";
import { listTeam } from "@/lib/workspace";

/** GET → { members, invites, you: { id, role } } for the signed-in person's workspace. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  try {
    return Response.json({ ...(await listTeam(user.workspaceId)), you: { id: user.id, role: user.role } }, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
