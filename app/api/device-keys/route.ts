import { connection } from "next/server";
import { AuthError, requireUser } from "@/lib/auth";
import { createDeviceKey, listDeviceKeys } from "@/lib/device-keys";

/** GET → { keys } for the signed-in person's workspace (never the secrets). */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  return Response.json({ keys: await listDeviceKeys(user.workspaceId) }, { headers: { "Cache-Control": "no-store" } });
}

/** POST { name } → 201 { key, secret }. The secret is returned only this once. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    const body = await request.json().catch(() => ({}));
    return Response.json(await createDeviceKey(user.workspaceId, user.id, body?.name), { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
