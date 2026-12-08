import "server-only";
import { EventEmitter } from "node:events";
import { deleteJobRow, jobIdsInWorkspace, loadJobs, loadJobsChangedSince, saveJob } from "./db";
import { STAGES, type JobStage, type JobStatus, type ScanJob, type StageKey, type StageStatus } from "./scan-jobs";

type Store = {
  jobs: Map<string, ScanJob>;
  events: EventEmitter;
  /** Resolves once saved jobs have been loaded from the database. */
  loaded: Promise<void> | null;
  /** Per-job chain of database writes, so writes for one job happen in order. */
  writes: Map<string, Promise<void>>;
  /** Ids deleted in this process, so an in-flight write can't bring a job back. */
  deleted: Set<string>;
  /** Workspace of each job removed in this process, so live pages can be told only about their own. */
  removedFrom: Map<string, string>;
  /** Newest updatedAt seen from the database, the cursor for syncJobs(). */
  syncedTo: number;
  /** The sync in flight, and when the last one finished (syncs are throttled). */
  syncing: Promise<void> | null;
  syncedAt: number;
};

// Route handlers can be bundled separately, so keep one store per process on
// globalThis. Every change is written through to Postgres (lib/db.ts). On a
// serverless host (Vercel) each request can run in a different instance, so a
// scan may be processed in one instance while a dashboard is streaming from
// another: syncJobs() pulls changes other instances made from the database, and
// the live stream calls it every couple of seconds.
const g = globalThis as typeof globalThis & { __scanJobStore?: Store };
const store: Store = (g.__scanJobStore ??= (() => {
  const events = new EventEmitter();
  events.setMaxListeners(0); // one listener per open live page
  return { jobs: new Map(), events, loaded: null, writes: new Map(), deleted: new Set(), removedFrom: new Map(), syncedTo: 0, syncing: null, syncedAt: 0 };
})());
// A store created by an older version of this module (dev hot reload) may lack newer fields.
store.writes ??= new Map();
store.deleted ??= new Set();
store.removedFrom ??= new Map();
store.loaded ??= null;
store.syncedTo ??= 0;
store.syncing ??= null;
store.syncedAt ??= 0;

/** Queue a database write for a job behind any earlier write for the same job. Never throws. */
function queueWrite(id: string, write: () => Promise<void>) {
  const prev = store.writes.get(id) ?? Promise.resolve();
  const next = prev.then(write).catch(err => console.error(`[db] write for ${id} failed:`, err));
  store.writes.set(id, next);
  void next.finally(() => { if (store.writes.get(id) === next) store.writes.delete(id); });
}

function emit(job: ScanJob) {
  const snapshot = structuredClone(job);
  store.events.emit("job", snapshot);
  if (!store.deleted.has(job.id)) queueWrite(job.id, () => (store.deleted.has(job.id) ? Promise.resolve() : saveJob(snapshot)));
}

/**
 * Loads saved jobs from the database into memory, once per process. Await this
 * before reading or creating jobs. Scans that were mid-processing when the
 * server stopped are marked failed so they can be retried. If the database is
 * unreachable the app keeps running memory-only and the next call tries again.
 */
export async function ensureJobsLoaded(): Promise<void> {
  await loadOnce();
  await syncJobs();
}

function loadOnce(): Promise<void> {
  store.loaded ??= (async () => {
    const saved = await loadJobs();
    // Jobs created before the database was reachable: save them now so they survive a restart.
    const savedIds = new Set(saved.map(j => j.id));
    for (const job of store.jobs.values()) {
      if (!savedIds.has(job.id)) { const snapshot = structuredClone(job); queueWrite(job.id, () => saveJob(snapshot)); }
    }
    for (const job of saved) {
      if (store.jobs.has(job.id) || store.deleted.has(job.id)) continue;
      store.jobs.set(job.id, job);
    }
    // Keep insertion order oldest → newest, which listJobs() relies on.
    const ordered = [...store.jobs.values()].sort((a, b) => a.createdAt - b.createdAt);
    store.jobs = new Map(ordered.map(j => [j.id, j]));
    // A scan still "processing" long after any request could still be running was cut off: mark it failed.
    // Recent ones may be running right now in another instance, so leave them alone.
    const now = Date.now();
    for (const job of saved) {
      if (job.status !== "processing" || now - job.updatedAt < STALE_PROCESSING_MS) continue;
      const live = store.jobs.get(job.id);
      if (!live || live.updatedAt > job.updatedAt) continue; // already picked up again in this process
      for (const s of live.stages) if (s.status === "running") { s.status = "failed"; s.endedAt = now; s.detail = "Interrupted"; }
      Object.assign(live, { status: "failed", error: "The server stopped before this scan finished. Retry it to process it again.", finishedAt: now, updatedAt: now });
      emit(live);
    }
    store.syncedTo = saved.reduce((max, j) => Math.max(max, j.updatedAt), store.syncedTo);
    store.syncedAt = Date.now();
    if (saved.length) console.log(`[db] loaded ${saved.length} saved scan${saved.length === 1 ? "" : "s"}`);
  })().catch(err => {
    console.error("[db] could not load saved scans; running memory-only for now:", err);
    store.loaded = null;
  });
  return store.loaded;
}

/** Longer than any request can run (maxDuration 300 s), so a "processing" job this old is not running anywhere. */
const STALE_PROCESSING_MS = 6 * 60_000;
const SYNC_EVERY_MS = 1_000;
/** Re-read a little before the cursor, in case instances' clocks differ slightly. */
const SYNC_OVERLAP_MS = 5_000;

/** Tells this process's live pages about a job, without writing it back to the database. */
function announce(job: ScanJob) {
  store.events.emit("job", structuredClone(job));
}

/**
 * Pulls jobs other server instances created or changed since the last sync,
 * keeps whichever copy is newer, and tells open live pages. Throttled to about
 * once a second; never throws.
 */
export function syncJobs(): Promise<void> {
  if (store.syncing) return store.syncing;
  if (Date.now() - store.syncedAt < SYNC_EVERY_MS) return Promise.resolve();
  store.syncing = (async () => {
    try {
      const changed = await loadJobsChangedSince(store.syncedTo - SYNC_OVERLAP_MS);
      let added = false;
      for (const job of changed) {
        store.syncedTo = Math.max(store.syncedTo, job.updatedAt);
        if (store.deleted.has(job.id)) continue;
        const mine = store.jobs.get(job.id);
        if (mine && mine.updatedAt >= job.updatedAt) continue;
        if (!mine) added = true;
        store.jobs.set(job.id, job);
        announce(job);
      }
      if (added) {
        const ordered = [...store.jobs.values()].sort((a, b) => a.createdAt - b.createdAt);
        store.jobs = new Map(ordered.map(j => [j.id, j]));
      }
    } catch (err) {
      console.error("[db] sync failed:", err);
    } finally {
      store.syncedAt = Date.now();
      store.syncing = null;
    }
  })();
  return store.syncing;
}

/**
 * Drops jobs that another instance deleted from the database. Jobs created in the
 * last minute are kept, since their first write may still be on its way.
 */
export async function reconcileDeletions(workspaceId: string): Promise<void> {
  try {
    const ids = await jobIdsInWorkspace(workspaceId);
    const cutoff = Date.now() - 60_000;
    for (const job of [...store.jobs.values()]) {
      if (job.workspaceId !== workspaceId || ids.has(job.id) || job.createdAt > cutoff || store.writes.has(job.id)) continue;
      store.jobs.delete(job.id);
      store.deleted.add(job.id);
      store.removedFrom.set(job.id, job.workspaceId);
      store.events.emit("removed", job.id);
    }
  } catch (err) {
    console.error("[db] reconcile failed:", err);
  }
}

/**
 * Waits for every queued database write. Call at the end of background work
 * (after()): on a serverless host the instance may be frozen as soon as the
 * callback returns, and an unfinished write would leave the job stuck.
 */
export async function flushJobWrites(): Promise<void> {
  while (store.writes.size) await Promise.allSettled([...store.writes.values()]);
}

function newId() {
  return `JOB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function freshStages(): JobStage[] {
  return STAGES.map(s => ({ key: s.key, status: "pending" as const }));
}

export function createJob(init: Pick<ScanJob, "deviceId" | "fileName" | "mimeType" | "sizeBytes" | "model" | "schema" | "workspaceId">): ScanJob {
  const now = Date.now();
  const job: ScanJob = {
    ...init,
    id: newId(),
    status: "processing",
    createdAt: now,
    updatedAt: now,
    retryCount: 0,
    stages: freshStages(),
    image: null,
  };
  store.jobs.set(job.id, job);
  emit(job);
  return job;
}

/**
 * A job by id. Pass the caller’s workspace to scope the lookup: a job from
 * another workspace is reported as missing. Internal callers (the pipeline)
 * omit it.
 */
export function getJob(id: string, workspaceId?: string): ScanJob | undefined {
  const job = store.jobs.get(id);
  if (!job || (workspaceId !== undefined && job.workspaceId !== workspaceId)) return undefined;
  return structuredClone(job);
}

/** The workspace a job belongs to, also for jobs removed in this process. */
export function jobWorkspace(id: string): string | undefined {
  return store.jobs.get(id)?.workspaceId ?? store.removedFrom.get(id);
}

/** A workspace’s jobs, newest first. */
export function listJobs(workspaceId: string): ScanJob[] {
  return [...store.jobs.values()].reverse().filter(j => j.workspaceId === workspaceId).map(j => structuredClone(j));
}

export function updateJob(id: string, patch: Partial<ScanJob>) {
  const job = store.jobs.get(id);
  if (!job) return;
  Object.assign(job, patch, { updatedAt: Date.now() });
  emit(job);
}

export function setStage(id: string, key: StageKey, status: StageStatus, detail?: string) {
  const job = store.jobs.get(id);
  if (!job) return;
  const stage = job.stages.find(s => s.key === key)!;
  const now = Date.now();
  if (status === "running") {
    stage.startedAt = now;
    stage.endedAt = undefined;
  } else {
    stage.startedAt ??= now;
    stage.endedAt = now;
  }
  stage.status = status;
  stage.detail = detail;
  job.updatedAt = now;
  emit(job);
}

/**
 * Removes a job from memory and tells every open live page. Returns the removed job,
 * or undefined if it wasn't there. The caller is responsible for any stored image.
 */
export function removeJob(id: string): ScanJob | undefined {
  const job = store.jobs.get(id);
  if (!job) return undefined;
  store.jobs.delete(id);
  store.deleted.add(id);
  store.removedFrom.set(id, job.workspaceId);
  store.events.emit("removed", id);
  queueWrite(id, () => deleteJobRow(id));
  return structuredClone(job);
}

/** Calls `listener` with a job's id when it is removed. Returns an unsubscribe function. */
export function subscribeRemovals(listener: (id: string) => void): () => void {
  store.events.on("removed", listener);
  return () => store.events.off("removed", listener);
}

export type DocumentListItem = {
  id: string;
  /** Generated title, or the file name while processing or after a failure. */
  title: string;
  /** Empty until a document has been generated. */
  documentType: string;
  summary: string;
  fieldCount: number;
  deviceId: string;
  fileName: string;
  imageUrl: string | null;
  createdAt: number;
  status: JobStatus;
  error?: string;
  /** A failed job can be retried only if its image was stored. */
  canRetry: boolean;
};

export type DocumentPage = {
  items: DocumentListItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** Document types across all documents, for the type filter. */
  types: string[];
  /** Number of scans in each status, before the status filter is applied. */
  statusCounts: Record<JobStatus, number>;
};

/** One page of scans, newest first, filtered by search text, document type and status. */
export function listDocuments({ workspaceId, page = 1, pageSize = 10, q = "", type = "", status = "" }: { workspaceId: string; page?: number; pageSize?: number; q?: string; type?: string; status?: string }): DocumentPage {
  const all = [...store.jobs.values()].reverse().filter(j => j.workspaceId === workspaceId);
  const types = [...new Set(all.flatMap(j => (j.document ? [j.document.documentType] : [])))];
  const query = q.trim().toLowerCase();
  const searched = all.filter(j => {
    if (type && j.document?.documentType !== type) return false;
    if (!query) return true;
    const d = j.document;
    return [d?.title, d?.documentType, d?.summary, j.deviceId, j.id, j.fileName, j.error, ...(d?.fields.map(f => `${f.label} ${f.value}`) ?? [])]
      .join(" ").toLowerCase().includes(query);
  });
  const statusCounts: Record<JobStatus, number> = { processing: 0, completed: 0, failed: 0 };
  for (const j of searched) statusCounts[j.status] += 1;
  const matches = status ? searched.filter(j => j.status === status) : searched;

  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const items = matches.slice((current - 1) * pageSize, current * pageSize).map((j): DocumentListItem => ({
    id: j.id,
    title: j.document?.title ?? j.fileName,
    documentType: j.document?.documentType ?? "",
    summary: j.document?.summary ?? "",
    fieldCount: j.document?.fields.length ?? 0,
    deviceId: j.deviceId,
    fileName: j.fileName,
    imageUrl: j.image?.url ?? null,
    createdAt: j.createdAt,
    status: j.status,
    error: j.error,
    canRetry: j.status === "failed" && !!j.image,
  }));
  return { items, total: matches.length, page: current, pageSize, pageCount, types, statusCounts };
}

/** Calls `listener` with a copy of a job every time it changes. Returns an unsubscribe function. */
export function subscribeJobs(listener: (job: ScanJob) => void): () => void {
  store.events.on("job", listener);
  return () => store.events.off("job", listener);
}
