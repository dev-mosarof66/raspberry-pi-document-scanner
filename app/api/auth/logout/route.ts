import { cookies } from "next/headers";
import { endSession, SESSION_COOKIE } from "@/lib/auth";

/** POST → ends the session and clears the cookie. */
export async function POST() {
  const jar = await cookies();
  await endSession(jar.get(SESSION_COOKIE)?.value).catch(err => console.error("[auth] logout:", err));
  jar.delete(SESSION_COOKIE);
  return Response.json({ ok: true });
}
