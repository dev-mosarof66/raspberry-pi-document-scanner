import { AuthError, requireUser } from "@/lib/auth";
import { getWorkspace, saveUserName, saveWorkspace } from "@/lib/workspace";

/** GET → { workspace } (null until set up). */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  return Response.json({ workspace: await getWorkspace(user.workspaceId) }, { headers: { "Cache-Control": "no-store" } });
}

/**
 * PUT { yourName?, workspace? } → { name?, workspace? }.
 * `yourName` sets the signed-in person's name; `workspace` updates this person’s workspace.
 */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const body = (await request.json().catch(() => ({}))) as { yourName?: unknown; workspace?: Record<string, unknown> };
    const result: { name?: string; workspace?: unknown } = {};
    if (body.workspace && user.role !== "owner") throw new AuthError("Only workspace owners can change the workspace details.", 403);
    if (body.workspace) result.workspace = await saveWorkspace(user.workspaceId, body.workspace);
    if (body.yourName !== undefined) result.name = await saveUserName(user.id, body.yourName);
    return Response.json(result);
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
