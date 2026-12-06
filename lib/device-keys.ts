import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { AuthError } from "./auth";
import { db, ensureSchema } from "./db";

// Devices (the Raspberry Pi agent, scripts, curl) authenticate scan uploads
// with a per-workspace API key: `Authorization: Bearer folio_…`. Only a hash
// is stored; the full key is shown once, when it is created.

export type DeviceKey = { id: string; name: string; prefix: string; createdAt: number; lastUsedAt: number | null };

const KEY_PREFIX = "folio_";
const hash = (key: string) => createHash("sha256").update(key).digest("hex");

function sql() {
  const client = db();
  if (!client) throw new AuthError("Device keys need a database. Set DATABASE_URL.", 503);
  return client;
}

type Row = { id: string; name: string; prefix: string; created: string; used: string | null };
const toKey = (r: Row): DeviceKey => ({
  id: r.id, name: r.name, prefix: r.prefix,
  createdAt: Math.round(Number(r.created)), lastUsedAt: r.used === null ? null : Math.round(Number(r.used)),
});

export async function listDeviceKeys(workspaceId: string): Promise<DeviceKey[]> {
  const q = sql();
  await ensureSchema();
  const rows = (await q`
    select id, name, prefix, extract(epoch from created_at) * 1000 as created, extract(epoch from last_used_at) * 1000 as used
    from device_keys where workspace_id = ${workspaceId} and revoked_at is null order by created_at desc`) as Row[];
  return rows.map(toKey);
}

/** Creates a key. The returned `secret` is the only time the full key is available. */
export async function createDeviceKey(workspaceId: string, userId: string, rawName: unknown): Promise<{ key: DeviceKey; secret: string }> {
  const name = typeof rawName === "string" ? rawName.trim().slice(0, 60) : "";
  if (!name) throw new AuthError("Name the device this key is for.", 400);
  const q = sql();
  await ensureSchema();
  const [{ n }] = (await q`select count(*)::int as n from device_keys where workspace_id = ${workspaceId} and revoked_at is null`) as { n: number }[];
  if (n >= 50) throw new AuthError("This workspace already has 50 device keys. Revoke one first.", 409);
  const secret = `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
  const [row] = (await q`
    insert into device_keys (id, workspace_id, name, prefix, key_hash, created_by)
    values (${`key_${randomBytes(8).toString("hex")}`}, ${workspaceId}, ${name}, ${secret.slice(0, KEY_PREFIX.length + 6)}, ${hash(secret)}, ${userId})
    returning id, name, prefix, extract(epoch from created_at) * 1000 as created, null as used`) as Row[];
  return { key: toKey(row), secret };
}

export async function revokeDeviceKey(workspaceId: string, id: string): Promise<boolean> {
  const rows = (await sql()`
    update device_keys set revoked_at = now() where id = ${id} and workspace_id = ${workspaceId} and revoked_at is null returning id`) as { id: string }[];
  return rows.length > 0;
}

/** The workspace a device key belongs to, or null if it's unknown or revoked. Records the use. */
export async function workspaceForKey(secret: string): Promise<{ workspaceId: string; keyName: string } | null> {
  if (!secret.startsWith(KEY_PREFIX) || secret.length > 200) return null;
  const q = db();
  if (!q) return null;
  await ensureSchema();
  const [row] = (await q`
    update device_keys set last_used_at = now()
    where key_hash = ${hash(secret)} and revoked_at is null
    returning workspace_id, name`) as { workspace_id: string; name: string }[];
  return row ? { workspaceId: row.workspace_id, keyName: row.name } : null;
}

/** Reads a device key from `Authorization: Bearer <key>` or the `X-Folio-Key` header. */
export function keyFromRequest(request: Request): string | null {
  const auth = request.headers.get("authorization");
  const bearer = auth?.match(/^Bearer\s+(\S+)$/i)?.[1];
  return bearer ?? request.headers.get("x-folio-key")?.trim() ?? null;
}
