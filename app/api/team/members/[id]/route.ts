import { AuthError, requireUser } from "@/lib/auth";
import { removeMember } from "@/lib/workspace";

/** DELETE → 204. Owners only. Removes the member and ends their sessions. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/team/members/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    await removeMember(user, (await ctx.params).id);
    return new Response(null, { status: 204 });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
