import "server-only";
import { EventEmitter } from "node:events";
import { STAGES, type JobStage, type ScanJob, type StageKey, type StageStatus } from "./scan-jobs";

const MAX_JOBS = 50;

type Store = { jobs: Map<string, ScanJob>; events: EventEmitter };

// Route handlers can be bundled separately, so keep one store per process on
// globalThis. Jobs live in memory: they are lost when the server restarts.
const g = globalThis as typeof globalThis & { __scanJobStore?: Store };
const store: Store = (g.__scanJobStore ??= (() => {
  const events = new EventEmitter();
  events.setMaxListeners(0); // one listener per open live page
  return { jobs: new Map(), events };
})());

function emit(job: ScanJob) {
  store.events.emit("job", structuredClone(job));
}

function newId() {
  return `JOB-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
}

export function freshStages(): JobStage[] {
  return STAGES.map(s => ({ key: s.key, status: "pending" as const }));
}

export function createJob(init: Pick<ScanJob, "deviceId" | "fileName" | "mimeType" | "sizeBytes" | "model">): ScanJob {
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
  while (store.jobs.size > MAX_JOBS) {
    const oldest = store.jobs.keys().next().value!;
    store.jobs.delete(oldest);
  }
  emit(job);
  return job;
}

export function getJob(id: string): ScanJob | undefined {
  const job = store.jobs.get(id);
  return job && structuredClone(job);
}

/** Newest first. */
export function listJobs(): ScanJob[] {
  return [...store.jobs.values()].reverse().map(j => structuredClone(j));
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

export type DocumentListItem = {
  id: string;
  title: string;
  documentType: string;
  summary: string;
  fieldCount: number;
  deviceId: string;
  fileName: string;
  imageUrl: string | null;
  createdAt: number;
};

export type DocumentPage = {
  items: DocumentListItem[];
  total: number;
  page: number;
  pageSize: number;
  pageCount: number;
  /** Document types across all documents, for the filter chips. */
  types: string[];
};

/** One page of generated documents, newest first, filtered by search text and type. */
export function listDocuments({ page = 1, pageSize = 10, q = "", type = "" }: { page?: number; pageSize?: number; q?: string; type?: string }): DocumentPage {
  const all = [...store.jobs.values()].reverse().filter(j => j.document);
  const types = [...new Set(all.map(j => j.document!.documentType))];
  const query = q.trim().toLowerCase();
  const matches = all.filter(j => {
    const d = j.document!;
    if (type && d.documentType !== type) return false;
    if (!query) return true;
    return [d.title, d.documentType, d.summary, j.deviceId, j.id, j.fileName, ...d.fields.map(f => `${f.label} ${f.value}`)]
      .join(" ").toLowerCase().includes(query);
  });
  const pageCount = Math.max(1, Math.ceil(matches.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const items = matches.slice((current - 1) * pageSize, current * pageSize).map(j => ({
    id: j.id,
    title: j.document!.title,
    documentType: j.document!.documentType,
    summary: j.document!.summary,
    fieldCount: j.document!.fields.length,
    deviceId: j.deviceId,
    fileName: j.fileName,
    imageUrl: j.image?.url ?? null,
    createdAt: j.createdAt,
  }));
  return { items, total: matches.length, page: current, pageSize, pageCount, types };
}

/** Calls `listener` with a copy of a job every time it changes. Returns an unsubscribe function. */
export function subscribeJobs(listener: (job: ScanJob) => void): () => void {
  store.events.on("job", listener);
  return () => store.events.off("job", listener);
}
