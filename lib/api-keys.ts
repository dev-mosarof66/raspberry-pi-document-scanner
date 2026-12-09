import "server-only";
import { AuthError } from "./auth";
import { db, ensureSchema } from "./db";
import { canEncrypt, open, seal } from "./secret-box";

// Each workspace can bring its own Gemini and LlamaParse keys. They are stored
// encrypted and used for that workspace's scans; a workspace without its own key
// uses the server's key from .env.local, if there is one.

export const KEY_PROVIDERS = {
  gemini: { name: "Google Gemini", env: "GEMINI_API_KEY" },
  llamaparse: { name: "LlamaParse", env: "LLAMA_CLOUD_API_KEY" },
} as const;
export type KeyProvider = keyof typeof KEY_PROVIDERS;

export function isKeyProvider(v: unknown): v is KeyProvider {
  return typeof v === "string" && v in KEY_PROVIDERS;
}

export type KeyStatus = {
  provider: KeyProvider;
  name: string;
  /** workspace: its own key · server: the .env.local key · none: no key at all */
  source: "workspace" | "server" | "none";
  /** Last 4 characters of the workspace's key, to tell keys apart. */
  hint: string | null;
  updatedAt: string | null;
};

type Row = {
  gemini_key: string | null;
  gemini_key_hint: string | null;
  gemini_key_at: string | null;
  llama_key: string | null;
  llama_key_hint: string | null;
  llama_key_at: string | null;
};

const serverKey = (p: KeyProvider) => process.env[KEY_PROVIDERS[p].env] || null;

async function row(workspaceId: string): Promise<Row | null> {
  const sql = db();
  if (!sql || !workspaceId) return null;
  await ensureSchema();
  const [r] = (await sql`
    select gemini_key, gemini_key_hint, gemini_key_at, llama_key, llama_key_hint, llama_key_at
    from workspaces where id = ${workspaceId}`) as Row[];
  return r ?? null;
}

const cols = (p: KeyProvider, r: Row) =>
  p === "gemini"
    ? { sealed: r.gemini_key, hint: r.gemini_key_hint, at: r.gemini_key_at }
    : { sealed: r.llama_key, hint: r.llama_key_hint, at: r.llama_key_at };

/** The key to use for this workspace: its own, else the server's, else null. */
export async function resolveKey(
  workspaceId: string,
  provider: KeyProvider,
): Promise<string | null> {
  const r = await row(workspaceId).catch((err) => {
    console.error("[api-keys] lookup failed:", err);
    return null;
  });
  const sealed = r ? cols(provider, r).sealed : null;
  if (sealed) {
    try {
      return open(sealed);
    } catch (err) {
      console.error(
        `[api-keys] can't decrypt the ${provider} key of workspace ${workspaceId} (ENCRYPTION_KEY changed?):`,
        err,
      );
    }
  }
  return serverKey(provider);
}

export async function keyStatuses(workspaceId: string): Promise<KeyStatus[]> {
  const r = await row(workspaceId);
  return (Object.keys(KEY_PROVIDERS) as KeyProvider[]).map((p) => {
    const c = r ? cols(p, r) : { sealed: null, hint: null, at: null };
    return {
      provider: p,
      name: KEY_PROVIDERS[p].name,
      source: c.sealed ? "workspace" : serverKey(p) ? "server" : "none",
      hint: c.sealed ? c.hint : null,
      updatedAt: c.sealed && c.at ? new Date(c.at).toISOString() : null,
    };
  });
}

/** Saves (or with null, removes) a workspace's own key. */
export async function setWorkspaceKey(
  workspaceId: string,
  provider: KeyProvider,
  rawKey: string | null,
): Promise<void> {
  const sql = db();
  if (!sql)
    throw new AuthError("Saving keys needs a database. Set DATABASE_URL.", 503);
  await ensureSchema();
  let sealed: string | null = null;
  let hint: string | null = null;
  if (rawKey !== null) {
    const key = rawKey.trim();
    if (key.length < 10 || key.length > 500 || /\s/.test(key))
      throw new AuthError("That doesn't look like an API key.", 400);
    if (!canEncrypt())
      throw new AuthError(
        "The server can't store keys yet: ENCRYPTION_KEY is missing from .env.local.",
        503,
      );
    sealed = seal(key);
    hint = key.slice(-4);
  }
  const at = sealed ? new Date().toISOString() : null;
  if (provider === "gemini") {
    await sql`update workspaces set gemini_key = ${sealed}, gemini_key_hint = ${hint}, gemini_key_at = ${at}, updated_at = now() where id = ${workspaceId}`;
  } else {
    await sql`update workspaces set llama_key = ${sealed}, llama_key_hint = ${hint}, llama_key_at = ${at}, updated_at = now() where id = ${workspaceId}`;
  }
}
