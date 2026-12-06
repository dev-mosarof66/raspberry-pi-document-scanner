"use client";

import { useEffect, useState } from "react";

/**
 * Current time in ms, updated every `intervalMs` (fast ticks only while `fast`).
 * Starts at 0 and is set after mount, so prerendering never reads the clock.
 */
export function useNow(fast = false, intervalMs = fast ? 200 : 30_000) {
  const [now, setNow] = useState(0);
  useEffect(() => {
    const first = window.setTimeout(() => setNow(Date.now()), 0);
    const t = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => { window.clearTimeout(first); window.clearInterval(t); };
  }, [intervalMs]);
  return now;
}

/** First two letters of a file name, e.g. "receipt.png" → "RE". */
export function fileInitials(fileName: string) {
  const letters = fileName.replace(/\.[^.]+$/, "").replace(/[^a-z0-9]/gi, "");
  return (letters.slice(0, 2) || "DO").toUpperCase();
}

/* ---------- shared document table (Overview, Live capture, Documents) ---------- */

const DOC_TONES = ["lavender", "peach", "mint"] as const;

/** Initials of the first two words, any script: "Invoice #4821" → "I4". */
export function titleInitials(title: string) {
  return title.split(/\s+/).map(w => w.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean).slice(0, 2).join("").toUpperCase() || "SC";
}

/** Coloured document tile with initials, as used in the document tables. `index` picks the tone. */
export function DocThumb({ title, index }: { title: string; index: number }) {
  return <span className={`doc-thumb ${DOC_TONES[index % DOC_TONES.length]}`}><span>{titleInitials(title)}</span><i /></span>;
}

/** "Today, 9:41 AM", "Yesterday, 9:41 AM" or "Dec 3, 9:41 AM". Pass `now` from useNow(). */
export function scannedLabel(ts: number, now: number) {
  const time = new Date(ts).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (!now) return time;
  if (isSameDay(ts, now)) return `Today, ${time}`;
  if (isSameDay(ts, now - 86_400_000)) return `Yesterday, ${time}`;
  return `${new Date(ts).toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}

/** Small scan thumbnail; shows the file name's initials if there's no image or it fails to load. */
export function ScanThumb({ url, fileName, className = "doc-list-thumb" }: { url: string | null; fileName: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!url || failed) return <span className={`${className} doc-thumb-fallback`} aria-hidden>{fileInitials(fileName)}</span>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img className={className} src={url} alt="" loading="lazy" onError={() => setFailed(true)} />;
}

export function isSameDay(a: number, b: number) {
  return new Date(a).toDateString() === new Date(b).toDateString();
}
import type { ScanJob } from "@/lib/scan-jobs";
import { Icon } from "./icon";

export function formatDuration(ms: number) {
  if (ms < 0) ms = 0;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.floor(ms / 60_000)}m ${Math.round((ms % 60_000) / 1000)}s`;
}

export function formatTime(ts: number) {
  return new Date(ts).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

export function formatDateTime(ts: number) {
  return new Date(ts).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function formatSize(bytes: number) {
  return bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

export function jobDuration(job: ScanJob, now: number) {
  return (job.finishedAt ?? now) - job.createdAt;
}

const STATUS_LABEL: Record<ScanJob["status"], string> = { processing: "Processing", completed: "Completed", failed: "Failed" };
const STATUS_CLASS: Record<ScanJob["status"], string> = { processing: "processing", completed: "approved", failed: "failed" };

export function StatusPill({ status }: { status: ScanJob["status"] }) {
  return <span className={`status-pill ${STATUS_CLASS[status]}`}><i />{STATUS_LABEL[status]}</span>;
}

export function exportJson(job: ScanJob) {
  return JSON.stringify({ id: job.id, deviceId: job.deviceId, scannedAt: new Date(job.createdAt).toISOString(), image: job.image?.url ?? null, ...job.document, text: job.text }, null, 2);
}

export function exportHref(job: ScanJob) {
  return `data:application/json;charset=utf-8,${encodeURIComponent(exportJson(job))}`;
}

type DocTab = "fields" | "text" | "json";

/**
 * Fields / Text / JSON tabs for a job's generated document. Key it by job id to reset the tab.
 * `bare` drops the panel heading and title block, for pages that show those themselves.
 */
export function DocumentView({ job, notify, bare = false }: { job: ScanJob; notify: (message: string) => void; bare?: boolean }) {
  const [tab, setTab] = useState<DocTab>("fields");
  const doc = job.document;

  return (
    <>
      {!bare && <div className="panel-heading">
        <div><h2>Generated document</h2><p>{doc ? `${doc.language} · ${doc.fields.length} fields` : "Structured output from the scan"}</p></div>
        {doc && (
          <div className="lc-doc-actions">
            <button className="more-button" aria-label="Copy JSON" title="Copy JSON" onClick={() => { void navigator.clipboard.writeText(exportJson(job)); notify("Document JSON copied"); }}><Icon name="copy" size={15} /></button>
            <a className="more-button" aria-label="Download JSON" title="Download JSON" download={`${job.id}.json`} href={exportHref(job)}><Icon name="download" size={15} /></a>
          </div>
        )}
      </div>}
      {doc ? (
        <>
          {!bare && (
            <div className="lc-doc-head">
              <span className="lc-doc-type">{doc.documentType}</span>
              <h3>{doc.title}</h3>
              {doc.summary && <p>{doc.summary}</p>}
            </div>
          )}
          <div className={`lc-tabs ${bare ? "lc-tabs-bare" : ""}`} role="tablist">
            {(["fields", "text", "json"] as const).map(t => <button key={t} role="tab" aria-selected={tab === t} className={tab === t ? "active" : ""} onClick={() => setTab(t)}>{{ fields: "Fields", text: "Text", json: "JSON" }[t]}</button>)}
          </div>
          {tab === "fields" && (doc.fields.length
            ? <dl className="lc-fields">{doc.fields.map((f, i) => <div key={i}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>
            : <p className="lc-muted">No fields were found.</p>)}
          {tab === "text" && <pre className="lc-pre">{job.text}</pre>}
          {tab === "json" && <pre className="lc-pre">{JSON.stringify(doc, null, 2)}</pre>}
        </>
      ) : job.status === "processing" ? (
        <div className="lc-skeleton" aria-label="Generating document">
          <span className="lc-doc-type">{job.text ? "Structuring…" : "Reading the page…"}</span>
          <i style={{ width: "62%" }} /><i style={{ width: "88%" }} /><i style={{ width: "74%" }} /><i style={{ width: "80%" }} /><i style={{ width: "45%" }} />
          {job.text && <pre className="lc-pre lc-pre-live">{job.text}</pre>}
        </div>
      ) : (
        <p className="lc-muted">No document was generated for this scan.</p>
      )}
    </>
  );
}
