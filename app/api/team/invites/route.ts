import { AuthError, requireUser } from "@/lib/auth";
import { inviteMember, revokeInvite } from "@/lib/workspace";

const fail = (err: unknown) => {
  if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
  throw err;
};

/** POST { email } → 201 { invite }. Owners only. Emails the person a link to sign in and join. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const body = await request.json().catch(() => ({}));
    return Response.json({ invite: await inviteMember(user, body?.email, new URL(request.url).origin) }, { status: 201 });
  } catch (err) {
    return fail(err);
  }
}

/** DELETE { email } → 204. Owners only. Cancels a pending invite. */
export async function DELETE(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const body = await request.json().catch(() => ({}));
    await revokeInvite(user, body?.email);
    return new Response(null, { status: 204 });
  } catch (err) {
    return fail(err);
  }
}
