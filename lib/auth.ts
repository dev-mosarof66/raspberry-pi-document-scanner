import "server-only";
import { createHash, randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";
import { db, ensureSchema } from "./db";
import { sendMail } from "./mailer";

// Passwordless sign-in: the user enters an email, we send a 6-digit code to it,
// and entering the code proves they own the address. Anyone can sign up: a new
// account gets its own workspace (tenant), unless the email was invited to an
// existing one. Each account's email receives its workspace's finished documents.

export const SESSION_COOKIE = "folio_session";
const SESSION_DAYS = 30;
const CODE_MINUTES = 10;
const CODE_RESEND_SECONDS = 30;
const MAX_ATTEMPTS = 5;

export type Role = "owner" | "member";
export type User = { id: string; email: string; name: string | null; deliver: boolean; extraRecipients: string[]; workspaceId: string; role: Role };

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

export function normalizeEmail(input: unknown): string {
  const email = typeof input === "string" ? input.trim().toLowerCase() : "";
  if (!EMAIL_RE.test(email) || email.length > 254) throw new AuthError("Enter a valid email address.", 400);
  return email;
}

export class AuthError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

function sql() {
  const client = db();
  if (!client) throw new AuthError("Sign-in needs a database. Set DATABASE_URL in .env.local.", 503);
  return client;
}

const sha256 = (s: string) => createHash("sha256").update(s).digest("hex");
const codeHash = (email: string, code: string) => sha256(`${email}:${code}`);

type UserRow = { id: string; email: string; name: string | null; deliver: boolean; extra_recipients: string[]; workspace_id: string; role: string };
const toUser = (r: UserRow): User => ({
  id: r.id, email: r.email, name: r.name ?? null, deliver: r.deliver, extraRecipients: r.extra_recipients ?? [],
  workspaceId: r.workspace_id, role: r.role === "member" ? "member" : "owner",
});

/** Emails a fresh sign-in code. Throws AuthError when asked again too quickly. */
export async function requestCode(rawEmail: unknown): Promise<void> {
  const email = normalizeEmail(rawEmail);
  const q = sql();
  await ensureSchema();
  const [recent] = (await q`select extract(epoch from (now() - sent_at)) as age from login_codes where email = ${email}`) as { age: number }[];
  if (recent && recent.age < CODE_RESEND_SECONDS) {
    throw new AuthError(`A code was just sent. Wait ${Math.ceil(CODE_RESEND_SECONDS - recent.age)} seconds before asking for another.`, 429);
  }
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  await q`
    insert into login_codes (email, code_hash, expires_at, attempts, sent_at)
    values (${email}, ${codeHash(email, code)}, now() + make_interval(mins => ${CODE_MINUTES}), 0, now())
    on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0, sent_at = now()`;
  await sendMail({
    to: [email],
    subject: `${code} is your Folio sign-in code`,
    text: `Your Folio sign-in code is ${code}.\n\nIt expires in ${CODE_MINUTES} minutes. If you didn't try to sign in, you can ignore this email.`,
    html: `<div style="font-family:Arial,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#1e1c2b">
      <p style="margin:0 0 12px;font-size:14px">Your Folio sign-in code is</p>
      <p style="margin:0 0 16px;font-size:30px;font-weight:bold;letter-spacing:6px;color:#6251ca">${code}</p>
      <p style="margin:0;color:#6b6879;font-size:12px;line-height:1.5">It expires in ${CODE_MINUTES} minutes. If you didn't try to sign in, you can ignore this email.</p>
    </div>`,
  });
}

/** Checks a code, creates the account on first sign-in, and returns a new session token. */
export async function verifyCode(rawEmail: unknown, rawCode: unknown): Promise<{ token: string; user: User }> {
  const email = normalizeEmail(rawEmail);
  const code = typeof rawCode === "string" ? rawCode.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) throw new AuthError("Enter the 6-digit code from the email.", 400);
  const q = sql();
  await ensureSchema();

  const [row] = (await q`select code_hash, attempts, expires_at > now() as fresh from login_codes where email = ${email}`) as { code_hash: string; attempts: number; fresh: boolean }[];
  if (!row || !row.fresh) throw new AuthError("This code has expired. Ask for a new one.", 400);
  if (row.attempts >= MAX_ATTEMPTS) throw new AuthError("Too many wrong codes. Ask for a new one.", 429);
  const expected = Buffer.from(row.code_hash, "hex");
  const actual = Buffer.from(codeHash(email, code), "hex");
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    await q`update login_codes set attempts = attempts + 1 where email = ${email}`;
    throw new AuthError("That code isn't right. Check the email and try again.", 400);
  }
  await q`delete from login_codes where email = ${email}`;

  let [user] = (await q`select id, email, name, deliver, extra_recipients, workspace_id, role from users where email = ${email}`) as UserRow[];
  if (!user) {
    // First sign-in: join the workspace this email was invited to, or start a new one.
    const [invite] = (await q`delete from invites where email = ${email} returning workspace_id`) as { workspace_id: string }[];
    const userId = randomUUID();
    let workspaceId = invite?.workspace_id;
    if (!workspaceId) {
      workspaceId = `ws_${randomBytes(9).toString("base64url")}`;
      await q`insert into workspaces (id, created_by) values (${workspaceId}, ${userId})`;
    }
    [user] = (await q`
      insert into users (id, email, workspace_id, role) values (${userId}, ${email}, ${workspaceId}, ${invite ? "member" : "owner"})
      on conflict (email) do update set email = excluded.email
      returning id, email, name, deliver, extra_recipients, workspace_id, role`) as UserRow[];
  }

  const token = randomBytes(32).toString("base64url");
  await q`insert into sessions (token_hash, user_id, expires_at) values (${sha256(token)}, ${user.id}, now() + make_interval(days => ${SESSION_DAYS}))`;
  return { token, user: toUser(user) };
}

export async function userForToken(token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const client = db();
  if (!client) return null;
  await ensureSchema();
  const [row] = (await client`
    select u.id, u.email, u.name, u.deliver, u.extra_recipients, u.workspace_id, u.role
    from sessions s join users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now() and u.workspace_id is not null`) as UserRow[];
  return row ? toUser(row) : null;
}

/** The signed-in user for this request, or null. For route handlers and server code. */
export async function currentUser(): Promise<User | null> {
  return userForToken((await cookies()).get(SESSION_COOKIE)?.value);
}

/** For route handlers: the signed-in user, or a 401 response to return as-is. */
export async function requireUser(): Promise<User | Response> {
  const user = await currentUser();
  return user ?? Response.json({ error: "Sign in to continue." }, { status: 401 });
}

export async function endSession(token: string | undefined): Promise<void> {
  const client = db();
  if (!token || !client) return;
  await client`delete from sessions where token_hash = ${sha256(token)}`;
}

export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  };
}

/** Updates the signed-in user's delivery preferences. */
export async function updateDelivery(userId: string, patch: { deliver?: unknown; extraRecipients?: unknown }): Promise<User> {
  const q = sql();
  const deliver = typeof patch.deliver === "boolean" ? patch.deliver : null;
  let extra: string[] | null = null;
  if (patch.extraRecipients !== undefined) {
    const list = Array.isArray(patch.extraRecipients) ? patch.extraRecipients : String(patch.extraRecipients).split(/[,;\s]+/);
    extra = [...new Set(list.map(x => String(x).trim().toLowerCase()).filter(Boolean))];
    if (extra.length > 10) throw new AuthError("Add at most 10 extra addresses.", 400);
    const bad = extra.find(a => !EMAIL_RE.test(a));
    if (bad) throw new AuthError(`"${bad}" is not a valid email address.`, 400);
  }
  const [row] = (await q`
    update users set
      deliver = coalesce(${deliver}::boolean, deliver),
      extra_recipients = coalesce(${extra}::text[], extra_recipients)
    where id = ${userId}
    returning id, email, name, deliver, extra_recipients, workspace_id, role`) as UserRow[];
  if (!row) throw new AuthError("Account not found.", 404);
  return toUser(row);
}

/** Who should receive a workspace's finished documents: each opted-in member plus their extra addresses. */
export async function deliveryRecipients(workspaceId: string): Promise<string[]> {
  const client = db();
  if (!client) return [];
  await ensureSchema();
  const rows = (await client`select email, extra_recipients from users where deliver and workspace_id = ${workspaceId}`) as { email: string; extra_recipients: string[] }[];
  return [...new Set(rows.flatMap(r => [r.email, ...(r.extra_recipients ?? [])]))];
}
