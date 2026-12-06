import { AuthError, requireUser, updateDelivery } from "@/lib/auth";
import { getWorkspace } from "@/lib/workspace";

/**
 * GET → { user, workspace, needsOnboarding } for the signed-in account, or 401.
 * needsOnboarding is true until the workspace exists and this person has a name.
 */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const workspace = await getWorkspace(user.workspaceId);
  return Response.json({ user, workspace, needsOnboarding: !workspace || !user.name }, { headers: { "Cache-Control": "no-store" } });
}

/** PATCH { deliver?, extraRecipients? } → { user } with updated email delivery settings. */
export async function PATCH(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const body = await request.json().catch(() => ({}));
    return Response.json({ user: await updateDelivery(user.id, body) });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
