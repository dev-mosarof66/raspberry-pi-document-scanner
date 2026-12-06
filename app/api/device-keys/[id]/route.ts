import { requireUser } from "@/lib/auth";
import { revokeDeviceKey } from "@/lib/device-keys";

/** DELETE → 204. Revokes the key; devices using it get 401 from then on. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/device-keys/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  return (await revokeDeviceKey(user.workspaceId, id)) ? new Response(null, { status: 204 }) : Response.json({ error: "Key not found." }, { status: 404 });
}
