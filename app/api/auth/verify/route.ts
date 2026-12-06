import { cookies } from "next/headers";
import { AuthError, sessionCookie, verifyCode } from "@/lib/auth";

/** POST { email, code } → 200 { user } and sets the session cookie. */
export async function POST(request: Request) {
  try {
    const { email, code } = await request.json().catch(() => ({}));
    const { token, user } = await verifyCode(email, code);
    (await cookies()).set(sessionCookie(token));
    return Response.json({ user });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    console.error("[auth] verify failed:", err);
    return Response.json({ error: "Sign-in failed. Try again." }, { status: 500 });
  }
}
