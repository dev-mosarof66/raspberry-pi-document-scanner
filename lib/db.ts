import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import type { ScanJob } from "./scan-jobs";

// Postgres (Neon) persistence for scan jobs. The in-memory job store stays the
// live source for the dashboard; every change is written through to here, and
// the store is filled from here when the server starts.

let client: NeonQueryFunction<false, false> | null | undefined;

/** The SQL client, or null when DATABASE_URL isn't set (the app then runs memory-only). */
export function db() {
  if (client === undefined) client = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
  return client;
}

let schemaReady: Promise<void> | null = null;

/** Creates the table on first use. Safe to call repeatedly. */
export function ensureSchema(): Promise<void> {
  const sql = db();
  if (!sql) return Promise.resolve();
  schemaReady ??= (async () => {
    await sql`
      create table if not exists scan_jobs (
        id          text primary key,
        status      text not null,
        device_id   text not null,
        created_at  timestamptz not null,
        updated_at  timestamptz not null,
        data        jsonb not null
      )`;
    await sql`create index if not exists scan_jobs_created_at_idx on scan_jobs (created_at desc)`;
    // Accounts. Signing in with a new email creates one; its email is where documents are sent.
    await sql`
      create table if not exists users (
        id                text primary key,
        email             text not null unique,
        created_at        timestamptz not null default now(),
        deliver           boolean not null default true,
        extra_recipients  text[] not null default '{}'
      )`;
    await sql`alter table users add column if not exists name text`;
    // The shared workspace (one row), filled in by the first person to sign in.
    await sql`
      create table if not exists workspace (
        id              int primary key default 1 check (id = 1),
        name            text not null,
        business_type   text not null,
        team_size       text,
        country         text,
        document_types  text[] not null default '{}',
        created_by      text references users(id) on delete set null,
        created_at      timestamptz not null default now(),
        updated_at      timestamptz not null default now()
      )`;
    // One pending sign-in code per email, stored hashed.
    await sql`
      create table if not exists login_codes (
        email       text primary key,
        code_hash   text not null,
        expires_at  timestamptz not null,
        attempts    int not null default 0,
        sent_at     timestamptz not null default now()
      )`;
    // Sessions are keyed by a hash of the cookie token, so a database leak doesn't leak live sessions.
    await sql`
      create table if not exists sessions (
        token_hash  text primary key,
        user_id     text not null references users(id) on delete cascade,
        expires_at  timestamptz not null,
        created_at  timestamptz not null default now()
      )`;
    await migrateToWorkspaces(sql);
  })().catch(err => {
    schemaReady = null; // let the next call try again
    throw err;
  });
  return schemaReady;
}

/** The workspace that data from before multi-tenancy is moved into. */
export const DEFAULT_WORKSPACE_ID = "default";

/**
 * Multi-tenancy: every user, scan, schema, notification and device key belongs
 * to one workspace. Data from the single-workspace version is moved into the
 * "default" workspace once, so nothing is lost. Safe to run repeatedly.
 */
async function migrateToWorkspaces(sql: NeonQueryFunction<false, false>) {
  await sql`
    create table if not exists workspaces (
      id                text primary key,
      name              text not null default '',
      business_type     text not null default '',
      team_size         text,
      country           text,
      document_types    text[] not null default '{}',
      ocr_engine        text,
      active_schema_id  text,
      created_by        text,
      created_at        timestamptz not null default now(),
      updated_at        timestamptz not null default now()
    )`;
  await sql`alter table users add column if not exists workspace_id text references workspaces(id) on delete cascade`;
  await sql`alter table users add column if not exists role text not null default 'owner'`;
  await sql`create index if not exists users_workspace_idx on users (workspace_id)`;
  await sql`alter table scan_jobs add column if not exists workspace_id text`;
  await sql`create index if not exists scan_jobs_workspace_idx on scan_jobs (workspace_id, created_at desc)`;
  // A pending invite: the first sign-in with this email joins the workspace.
  await sql`
    create table if not exists invites (
      email         text primary key,
      workspace_id  text not null references workspaces(id) on delete cascade,
      invited_by    text,
      created_at    timestamptz not null default now()
    )`;
  // Device API keys, stored hashed. The prefix is shown so people can tell keys apart.
  await sql`
    create table if not exists device_keys (
      id            text primary key,
      workspace_id  text not null references workspaces(id) on delete cascade,
      name          text not null,
      prefix        text not null,
      key_hash      text not null unique,
      created_by    text,
      created_at    timestamptz not null default now(),
      last_used_at  timestamptz,
      revoked_at    timestamptz
    )`;
  await sql`
    create table if not exists extraction_schemas (
      id            text primary key,
      workspace_id  text not null references workspaces(id) on delete cascade,
      name          text not null,
      description   text not null default '',
      fields        jsonb not null,
      created_at    timestamptz not null default now(),
      updated_at    timestamptz not null default now()
    )`;
  await sql`create index if not exists extraction_schemas_workspace_idx on extraction_schemas (workspace_id)`;
  // The workspace's own API keys, encrypted (lib/secret-box.ts). The hint is the last 4 characters.
  await sql`
    alter table workspaces
      add column if not exists gemini_key text, add column if not exists gemini_key_hint text, add column if not exists gemini_key_at timestamptz,
      add column if not exists llama_key text, add column if not exists llama_key_hint text, add column if not exists llama_key_at timestamptz`;

  // Move anything without a workspace into the default one, carrying over the old shared workspace's details.
  const [orphans] = (await sql`
    select (select count(*) from users where workspace_id is null)::int
         + (select count(*) from scan_jobs where workspace_id is null)::int as n`) as { n: number }[];
  if (orphans.n > 0) {
    const [old] = (await sql`select to_regclass('public.workspace') is not null as present`) as { present: boolean }[];
    if (old.present) {
      await sql`
        insert into workspaces (id, name, business_type, team_size, country, document_types, created_by, created_at)
        select ${DEFAULT_WORKSPACE_ID}, name, business_type, team_size, country, document_types, created_by, created_at
        from workspace where id = 1
        on conflict (id) do nothing`;
    }
    await sql`insert into workspaces (id) values (${DEFAULT_WORKSPACE_ID}) on conflict (id) do nothing`;
    await sql`update users set workspace_id = ${DEFAULT_WORKSPACE_ID} where workspace_id is null`;
    await sql`
      update scan_jobs set workspace_id = ${DEFAULT_WORKSPACE_ID},
        data = jsonb_set(data, '{workspaceId}', to_jsonb(${DEFAULT_WORKSPACE_ID}::text))
      where workspace_id is null`;
  }
}

/** All saved jobs, oldest first. */
export async function loadJobs(): Promise<ScanJob[]> {
  const sql = db();
  if (!sql) return [];
  await ensureSchema();
  const rows = (await sql`select data from scan_jobs order by created_at asc`) as { data: ScanJob }[];
  return rows.map(r => r.data);
}

/** Jobs changed after `sinceMs` (by any server instance), oldest change first. */
export async function loadJobsChangedSince(sinceMs: number): Promise<ScanJob[]> {
  const sql = db();
  if (!sql) return [];
  await ensureSchema();
  const rows = (await sql`
    select data from scan_jobs where updated_at > to_timestamp(${sinceMs} / 1000.0)
    order by updated_at asc limit 500`) as { data: ScanJob }[];
  return rows.map(r => r.data);
}

/** Ids of a workspace's saved jobs, to notice jobs another instance deleted. */
export async function jobIdsInWorkspace(workspaceId: string): Promise<Set<string>> {
  const sql = db();
  if (!sql) return new Set();
  await ensureSchema();
  const rows = (await sql`select id from scan_jobs where workspace_id = ${workspaceId}`) as { id: string }[];
  return new Set(rows.map(r => r.id));
}

/** Inserts or updates a job. An older snapshot never overwrites a newer one. */
export async function saveJob(job: ScanJob): Promise<void> {
  const sql = db();
  if (!sql) return;
  await ensureSchema();
  await sql`
    insert into scan_jobs (id, workspace_id, status, device_id, created_at, updated_at, data)
    values (${job.id}, ${job.workspaceId}, ${job.status}, ${job.deviceId},
            to_timestamp(${job.createdAt} / 1000.0), to_timestamp(${job.updatedAt} / 1000.0),
            ${JSON.stringify(job)}::jsonb)
    on conflict (id) do update set
      workspace_id = excluded.workspace_id,
      status = excluded.status,
      device_id = excluded.device_id,
      updated_at = excluded.updated_at,
      data = excluded.data
    where scan_jobs.updated_at <= excluded.updated_at`;
}

export async function deleteJobRow(id: string): Promise<void> {
  const sql = db();
  if (!sql) return;
  await ensureSchema();
  await sql`delete from scan_jobs where id = ${id}`;
}
