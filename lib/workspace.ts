import "server-only";
import { AuthError, normalizeEmail, type User } from "./auth";
import { db, ensureSchema } from "./db";
import { sendMail } from "./mailer";
import { BUSINESS_TYPES, DOCUMENT_TYPES, TEAM_SIZES, type Workspace } from "./workspace-options";

// A workspace is one tenant: its members, scans, schemas, device keys and
// settings are invisible to every other workspace.

type Row = { name: string; business_type: string; team_size: string | null; country: string | null; document_types: string[] };
const toWorkspace = (r: Row): Workspace => ({ name: r.name, businessType: r.business_type, teamSize: r.team_size, country: r.country, documentTypes: r.document_types ?? [] });

function sql() {
  const client = db();
  if (!client) throw new AuthError("Workspaces need a database. Set DATABASE_URL.", 503);
  return client;
}

/** The workspace's details, or null until someone has set it up (named it). */
export async function getWorkspace(workspaceId: string): Promise<Workspace | null> {
  const client = db();
  if (!client) return null;
  await ensureSchema();
  const [row] = (await client`select name, business_type, team_size, country, document_types from workspaces where id = ${workspaceId}`) as Row[];
  return row && row.name ? toWorkspace(row) : null;
}

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Validates and saves a workspace's details. */
export async function saveWorkspace(workspaceId: string, input: Record<string, unknown>): Promise<Workspace> {
  const q = sql();
  const name = text(input.name, 80);
  if (!name) throw new AuthError("Give your workspace a name.", 400);
  const businessType = text(input.businessType, 60);
  if (!(BUSINESS_TYPES as readonly string[]).includes(businessType)) throw new AuthError("Choose the type of business.", 400);
  const teamSize = text(input.teamSize, 20) || null;
  if (teamSize && !(TEAM_SIZES as readonly string[]).includes(teamSize)) throw new AuthError("Choose a team size from the list.", 400);
  const country = text(input.country, 60) || null;
  const documentTypes = Array.isArray(input.documentTypes)
    ? [...new Set(input.documentTypes.filter((d): d is string => (DOCUMENT_TYPES as readonly string[]).includes(d as string)))]
    : [];

  await ensureSchema();
  const [row] = (await q`
    update workspaces set
      name = ${name}, business_type = ${businessType}, team_size = ${teamSize}, country = ${country},
      document_types = ${documentTypes}::text[], updated_at = now()
    where id = ${workspaceId}
    returning name, business_type, team_size, country, document_types`) as Row[];
  if (!row) throw new AuthError("Workspace not found.", 404);
  return toWorkspace(row);
}

/** Saves the signed-in person's display name. */
export async function saveUserName(userId: string, rawName: unknown): Promise<string> {
  const q = sql();
  const name = text(rawName, 80);
  if (!name) throw new AuthError("Enter your name.", 400);
  await q`update users set name = ${name} where id = ${userId}`;
  return name;
}

/* ---------- per-workspace settings ---------- */

export type WorkspaceSettings = { ocrEngine: string | null; activeSchemaId: string | null };

export async function getWorkspaceSettings(workspaceId: string): Promise<WorkspaceSettings> {
  const client = db();
  if (!client) return { ocrEngine: null, activeSchemaId: null };
  await ensureSchema();
  const [row] = (await client`select ocr_engine, active_schema_id from workspaces where id = ${workspaceId}`) as { ocr_engine: string | null; active_schema_id: string | null }[];
  return { ocrEngine: row?.ocr_engine ?? null, activeSchemaId: row?.active_schema_id ?? null };
}

export async function updateWorkspaceSettings(workspaceId: string, patch: Partial<WorkspaceSettings>) {
  const q = sql();
  await ensureSchema();
  if (patch.ocrEngine !== undefined) await q`update workspaces set ocr_engine = ${patch.ocrEngine}, updated_at = now() where id = ${workspaceId}`;
  if (patch.activeSchemaId !== undefined) await q`update workspaces set active_schema_id = ${patch.activeSchemaId}, updated_at = now() where id = ${workspaceId}`;
}

/* ---------- team ---------- */

export type Member = { id: string; email: string; name: string | null; role: "owner" | "member"; joinedAt: number };
export type Invite = { email: string; invitedAt: number };

export async function listTeam(workspaceId: string): Promise<{ members: Member[]; invites: Invite[] }> {
  const q = sql();
  await ensureSchema();
  const members = (await q`
    select id, email, name, role, extract(epoch from created_at) * 1000 as joined
    from users where workspace_id = ${workspaceId} order by created_at`) as { id: string; email: string; name: string | null; role: string; joined: string }[];
  const invites = (await q`
    select email, extract(epoch from created_at) * 1000 as at
    from invites where workspace_id = ${workspaceId} order by created_at`) as { email: string; at: string }[];
  return {
    members: members.map(m => ({ id: m.id, email: m.email, name: m.name, role: m.role === "member" ? "member" : "owner", joinedAt: Math.round(Number(m.joined)) })),
    invites: invites.map(i => ({ email: i.email, invitedAt: Math.round(Number(i.at)) })),
  };
}

function requireOwner(user: User) {
  if (user.role !== "owner") throw new AuthError("Only workspace owners can manage the team.", 403);
}

/** Invites an email to the workspace and emails them a sign-in link. */
export async function inviteMember(user: User, rawEmail: unknown, origin: string): Promise<Invite> {
  requireOwner(user);
  const email = normalizeEmail(rawEmail);
  const q = sql();
  await ensureSchema();
  const [existing] = (await q`select workspace_id from users where email = ${email}`) as { workspace_id: string }[];
  if (existing) {
    throw new AuthError(existing.workspace_id === user.workspaceId ? "That person is already in this workspace." : "That email already has its own Folio workspace.", 409);
  }
  const [invited] = (await q`select workspace_id from invites where email = ${email}`) as { workspace_id: string }[];
  if (invited && invited.workspace_id !== user.workspaceId) throw new AuthError("That email has already been invited to another workspace.", 409);
  await q`
    insert into invites (email, workspace_id, invited_by) values (${email}, ${user.workspaceId}, ${user.id})
    on conflict (email) do update set created_at = now(), invited_by = excluded.invited_by`;

  const workspace = await getWorkspace(user.workspaceId);
  const team = workspace?.name ?? "a Folio workspace";
  const link = `${origin}/login`;
  await sendMail({
    to: [email],
    subject: `${user.name ?? user.email} invited you to ${team} on Folio`,
    text: `${user.name ?? user.email} invited you to join ${team} on Folio.\n\nSign in with this email address to join: ${link}`,
    html: `<div style="font-family:Arial,sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#1e1c2b">
      <p style="margin:0 0 12px;font-size:15px"><strong>${escapeHtml(user.name ?? user.email)}</strong> invited you to join <strong>${escapeHtml(team)}</strong> on Folio.</p>
      <p style="margin:0 0 18px;font-size:14px;color:#4e4c5c">Sign in with this email address to join the workspace.</p>
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#6c5bd6;color:#fff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:8px">Join workspace</a>
    </div>`,
  }).catch(err => console.error(`[invite] email to ${email} failed:`, err));
  return { email, invitedAt: Date.now() };
}

export async function revokeInvite(user: User, rawEmail: unknown) {
  requireOwner(user);
  const email = normalizeEmail(rawEmail);
  await sql()`delete from invites where email = ${email} and workspace_id = ${user.workspaceId}`;
}

/** Removes a member (and signs them out everywhere). Owners can't remove themselves. */
export async function removeMember(user: User, memberId: string) {
  requireOwner(user);
  if (memberId === user.id) throw new AuthError("You can't remove yourself.", 400);
  const [row] = (await sql()`delete from users where id = ${memberId} and workspace_id = ${user.workspaceId} returning id`) as { id: string }[];
  if (!row) throw new AuthError("Member not found.", 404);
}

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
