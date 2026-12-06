import { AuthError, requestCode } from "@/lib/auth";

/** POST { email } → 200 and emails a 6-digit sign-in code. */
export async function POST(request: Request) {
  try {
    const { email } = await request.json().catch(() => ({}));
    await requestCode(email);
    return Response.json({ ok: true });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    console.error("[auth] could not send code:", err);
    return Response.json({ error: "The code couldn't be sent. Try again in a moment." }, { status: 502 });
  }
}
