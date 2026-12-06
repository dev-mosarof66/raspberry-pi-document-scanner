import { AuthError, requireUser } from "@/lib/auth";
import { isKeyProvider, keyStatuses, setWorkspaceKey } from "@/lib/api-keys";
import { checkGeminiKey } from "@/lib/gemini";
import { canEncrypt } from "@/lib/secret-box";

const noStore = { "Cache-Control": "no-store" };

/** Google's errors arrive as a JSON string; pull out the human message. */
function googleMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : "";
  const m = raw.match(/"message"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  const text = (m ? m[1].replace(/\\"/g, '"') : raw).trim();
  return text ? text.slice(0, 160) : "check the key and try again.";
}

/** GET → { keys: KeyStatus[], canStore }. Never returns a key, only its last 4 characters. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  return Response.json({ keys: await keyStatuses(user.workspaceId), canStore: canEncrypt() }, { headers: noStore });
}

/** PUT { provider: "gemini" | "llamaparse", key: string | null } → { keys }. null removes the workspace's key. Owners only. */
export async function PUT(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  try {
    if (user.role !== "owner") throw new AuthError("Only workspace owners can change API keys.", 403);
    const body = (await request.json().catch(() => ({}))) as { provider?: unknown; key?: unknown };
    if (!isKeyProvider(body.provider)) throw new AuthError('provider must be "gemini" or "llamaparse".', 400);
    if (body.key !== null && typeof body.key !== "string") throw new AuthError("Enter the API key.", 400);
    const key = typeof body.key === "string" ? body.key.trim() : null;

    if (key && body.provider === "gemini") {
      try {
        await checkGeminiKey(key);
      } catch (err) {
        throw new AuthError(`Google rejected this key: ${googleMessage(err)}`, 400);
      }
    }
    await setWorkspaceKey(user.workspaceId, body.provider, key);
    return Response.json({ keys: await keyStatuses(user.workspaceId) }, { headers: noStore });
  } catch (err) {
    if (err instanceof AuthError) return Response.json({ error: err.message }, { status: err.status });
    throw err;
  }
}
