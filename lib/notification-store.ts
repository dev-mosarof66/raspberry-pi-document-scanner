import "server-only";
import { EventEmitter } from "node:events";
import { DEFAULT_WORKSPACE_ID, db, ensureSchema } from "./db";
import { subscribeJobs } from "./job-store";
import type { AppNotification, NotificationKind, NotificationSnapshot } from "./notifications";
import type { ScanJob } from "./scan-jobs";

// Notifications are created from scan events (completed, failed, emailed),
// kept in memory for the live dashboard, written through to Postgres so they
// survive restarts, and pushed to open pages over /api/notifications/stream.
// Each workspace has its own feed; nobody sees another workspace's notifications.

const MAX = 100;
/** Ignore finishes older than this, e.g. jobs re-saved when the server starts. */
const FRESH_MS = 2 * 60_000;

type Store = {
  /** Newest first, per workspace. */
  feeds: Map<string, AppNotification[]>;
  events: EventEmitter;
  /** Per workspace: resolves once its saved notifications are loaded. */
  loaded: Map<string, Promise<void>>;
  /** Last status seen per job, to detect transitions. */
  seen: Map<string, string>;
  subscribed: boolean;
};

const g = globalThis as typeof globalThis & { __notificationStore2?: Store };
const store: Store = (g.__notificationStore2 ??= (() => {
  const events = new EventEmitter();
  events.setMaxListeners(0);
  return { feeds: new Map(), events, loaded: new Map(), seen: new Map(), subscribed: false };
})());

let tableReady: Promise<void> | null = null;

function ensureTable() {
  const sql = db();
  if (!sql) return Promise.resolve();
  tableReady ??= (async () => {
    await ensureSchema();
    await sql`
      create table if not exists notifications (
        id          text primary key,
        kind        text not null,
        title       text not null,
        body        text not null,
        job_id      text not null,
        created_at  timestamptz not null,
        read        boolean not null default false
      )`;
    await sql`alter table notifications add column if not exists workspace_id text`;
    await sql`update notifications set workspace_id = ${DEFAULT_WORKSPACE_ID} where workspace_id is null`;
    await sql`create index if not exists notifications_workspace_idx on notifications (workspace_id, created_at desc)`;
  })().catch(err => {
    tableReady = null;
    throw err;
  });
  return tableReady;
}

/** Run a database write in the background; the dashboard never waits on it. */
function persist(write: (sql: NonNullable<ReturnType<typeof db>>) => Promise<unknown>) {
  const sql = db();
  if (!sql) return;
  void ensureTable().then(() => write(sql)).catch(err => console.error("[notifications] database write failed:", err));
}

function feed(workspaceId: string) {
  let items = store.feeds.get(workspaceId);
  if (!items) store.feeds.set(workspaceId, (items = []));
  return items;
}

function add(workspaceId: string, n: AppNotification) {
  const items = feed(workspaceId);
  if (items.some(x => x.id === n.id)) return;
  items.unshift(n);
  items.sort((a, b) => b.createdAt - a.createdAt);
  items.length = Math.min(items.length, MAX);
  store.events.emit("notification", workspaceId, { ...n });
  persist(sql => sql`
    insert into notifications (id, workspace_id, kind, title, body, job_id, created_at, read)
    values (${n.id}, ${workspaceId}, ${n.kind}, ${n.title}, ${n.body}, ${n.jobId}, to_timestamp(${n.createdAt} / 1000.0), ${n.read})
    on conflict (id) do nothing`);
}

function describe(job: ScanJob, kind: NotificationKind, at: number): AppNotification {
  const name = job.document?.title ?? job.fileName;
  const base = { id: `${job.id}:${kind}:${at}`, kind, jobId: job.id, createdAt: at, read: false };
  if (kind === "completed") {
    const fields = job.document?.fields.length ?? 0;
    return { ...base, title: `${job.document?.documentType ?? "Document"} ready`, body: `${name} · ${fields} ${fields === 1 ? "field" : "fields"} from ${job.deviceId}` };
  }
  if (kind === "failed") return { ...base, title: "Scan failed", body: `${name} from ${job.deviceId}: ${job.error ?? "unknown error"}` };
  return { ...base, title: "Document emailed", body: `${name} sent to ${job.delivery?.to.join(", ") || "your team"}` };
}

/** Turn a job update into notifications when its status changes or it gets emailed. */
function onJob(job: ScanJob) {
  const prev = store.seen.get(job.id);
  const sent = job.delivery?.status === "sent" ? job.delivery : undefined;
  const emailKey = sent ? `email:${sent.at}` : "";
  store.seen.set(job.id, `${job.status}|${emailKey}`);
  const [prevStatus, prevEmail = ""] = prev?.split("|") ?? [];
  const now = Date.now();

  if ((job.status === "completed" || job.status === "failed") && prevStatus !== job.status) {
    const at = job.finishedAt ?? job.updatedAt;
    if (now - at < FRESH_MS) add(job.workspaceId, describe(job, job.status, at));
  }
  if (sent && emailKey !== prevEmail && now - sent.at < FRESH_MS) {
    add(job.workspaceId, describe(job, "emailed", sent.at));
  }
}

/** Starts watching scan events (once per process) and loads a workspace's saved notifications. */
export function ensureNotifications(workspaceId?: string): Promise<void> {
  if (!store.subscribed) {
    store.subscribed = true;
    subscribeJobs(onJob);
  }
  if (!workspaceId) return Promise.resolve();
  let loading = store.loaded.get(workspaceId);
  if (!loading) {
    loading = (async () => {
      const sql = db();
      if (!sql) return;
      await ensureTable();
      const rows = (await sql`
        select id, kind, title, body, job_id, extract(epoch from created_at) * 1000 as created_at, read
        from notifications where workspace_id = ${workspaceId} order by created_at desc limit ${MAX}`) as { id: string; kind: NotificationKind; title: string; body: string; job_id: string; created_at: string | number; read: boolean }[];
      const items = feed(workspaceId);
      const ids = new Set(items.map(n => n.id));
      for (const r of rows) {
        if (ids.has(r.id)) continue;
        items.push({ id: r.id, kind: r.kind, title: r.title, body: r.body, jobId: r.job_id, createdAt: Math.round(Number(r.created_at)), read: r.read });
      }
      items.sort((a, b) => b.createdAt - a.createdAt);
      items.length = Math.min(items.length, MAX);
    })().catch(err => {
      console.error("[notifications] could not load saved notifications:", err);
      store.loaded.delete(workspaceId);
    });
    store.loaded.set(workspaceId, loading);
  }
  return loading;
}

export function listNotifications(workspaceId: string): NotificationSnapshot {
  const items = feed(workspaceId);
  return { items: items.map(n => ({ ...n })), unread: items.filter(n => !n.read).length };
}

/** Mark a workspace's given notifications read, or all of them when ids is omitted. */
export function markRead(workspaceId: string, ids?: string[]) {
  const targets = feed(workspaceId).filter(n => !n.read && (!ids || ids.includes(n.id)));
  if (!targets.length) return;
  for (const n of targets) n.read = true;
  const changed = targets.map(n => n.id);
  store.events.emit("read", workspaceId, changed);
  persist(sql => sql`update notifications set read = true where workspace_id = ${workspaceId} and id = any(${changed})`);
}

/** Live updates for one workspace. Returns an unsubscribe function. */
export function subscribeNotifications(workspaceId: string, onAdd: (n: AppNotification) => void, onRead: (ids: string[]) => void) {
  const added = (ws: string, n: AppNotification) => { if (ws === workspaceId) onAdd(n); };
  const read = (ws: string, ids: string[]) => { if (ws === workspaceId) onRead(ids); };
  store.events.on("notification", added);
  store.events.on("read", read);
  return () => {
    store.events.off("notification", added);
    store.events.off("read", read);
  };
}
