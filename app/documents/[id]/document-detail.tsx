"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { STAGES, type ScanJob } from "@/lib/scan-jobs";
import { useJobs, useNotify } from "../../_components/app-shell";
import { EmailPanel } from "../../_components/email-panel";
import { Icon } from "../../_components/icon";
import { DocumentView, StatusPill, exportHref, exportJson, formatDateTime, formatDuration, formatSize, jobDuration } from "../../_components/job-ui";

async function retryJob(job: ScanJob, notify: (m: string) => void) {
  try {
    const res = await fetch(`/api/jobs/${job.id}/retry`, { method: "POST" });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
    notify(`Retrying ${job.id}`);
  } catch (err) {
    notify(`Retry failed: ${err instanceof Error ? err.message : "unknown error"}`);
  }
}

export function DocumentDetail() {
  const { id } = useParams<{ id: string }>();
  const { jobs, loaded } = useJobs();
  const notify = useNotify();
  const job = jobs.find(j => j.id === id);

  const back = <Link className="text-action doc-back" href="/documents"><Icon name="chevron" size={13} /> All documents</Link>;

  if (!job) {
    return (
      <>
        {back}
        <section className="panel lc-empty">
          <div className="lc-frame"><Icon name="files" size={30} /></div>
          <h2>{loaded ? "Document not found" : "Loading document…"}</h2>
          {loaded && <p>{id} isn&apos;t in memory. Scans are kept for the last 50 jobs and cleared when the server restarts.</p>}
        </section>
      </>
    );
  }

  const doc = job.document;
  const total = job.finishedAt ? formatDuration(jobDuration(job, job.finishedAt)) : "In progress";

  return (
    <>
      {back}

      <header className="dd-header">
        <div className="dd-title">
          <div className="dd-badges">
            {doc && <span className="lc-doc-type">{doc.documentType}</span>}
            <StatusPill status={job.status} />
            <span className="dd-id">{job.id}</span>
          </div>
          <h1>{doc?.title ?? job.fileName}</h1>
          {doc?.summary && <p>{doc.summary}</p>}
        </div>
        <div className="dd-actions">
          {job.status === "failed" && job.image && <button className="lc-retry" onClick={() => void retryJob(job, notify)}><Icon name="retry" size={13} /> Retry</button>}
          {doc && <button className="filter-button" onClick={() => { void navigator.clipboard.writeText(exportJson(job)); notify("Document JSON copied"); }}><Icon name="copy" size={14} /> Copy JSON</button>}
          {doc && <a className="filter-button dd-link" download={`${job.id}.json`} href={exportHref(job)}><Icon name="download" size={14} /> Download</a>}
          {job.image && <a className="primary-button" href={job.image.url} target="_blank" rel="noreferrer"><Icon name="external" size={14} /> Open original</a>}
        </div>
      </header>

      <section className="metrics-grid dd-facts" aria-label="Scan details">
        <article className="metric-card">
          <div className="metric-top"><span>Scanned</span><span className="metric-icon metric-purple"><Icon name="clock" size={16} /></span></div>
          <div className="dd-fact">{formatDateTime(job.createdAt)}</div>
          <div className="metric-foot">{job.fileName} · {formatSize(job.sizeBytes)}</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Device</span><span className="metric-icon metric-orange"><Icon name="cpu" size={16} /></span></div>
          <div className="dd-fact">{job.deviceId}</div>
          <div className="metric-foot">Raspberry Pi capture</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Extracted fields</span><span className="metric-icon metric-green"><Icon name="files" size={16} /></span></div>
          <div className="dd-fact">{doc ? doc.fields.length : "—"}</div>
          <div className="metric-foot">{doc ? `${doc.language} · ${job.text ? job.text.trim().split(/\s+/).length : 0} words` : "Nothing extracted"}</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Processing time</span><span className="metric-icon metric-blue"><Icon name="spark" size={16} /></span></div>
          <div className="dd-fact">{total}</div>
          <div className="metric-foot">{job.model}{job.retryCount ? ` · ${job.retryCount} ${job.retryCount === 1 ? "retry" : "retries"}` : ""}</div>
        </article>
      </section>

      {job.status === "failed" && (
        <div className="lc-alert lc-alert-bad dd-alert"><Icon name="alert" size={15} /><div><strong>Processing failed</strong><span>{job.error}</span></div></div>
      )}

      <section className="dd-main">
        <div className="panel screen-panel dd-scan">
          <div className="panel-heading"><div><h2>Original scan</h2><p>{job.image ? `${job.image.format.toUpperCase()}${job.image.width ? ` · ${job.image.width}×${job.image.height}` : ""}` : "Not stored"}</p></div></div>
          <div className="dd-image">
            {job.image
              // eslint-disable-next-line @next/next/no-img-element
              ? <img src={job.image.url} alt={`Original scan for ${doc?.title ?? job.id}`} />
              : <div className="lc-image-placeholder"><Icon name="image" size={26} /><span>Image not stored</span></div>}
          </div>
        </div>

        <div className="panel screen-panel dd-content">
          <div className="panel-heading"><div><h2>Extracted content</h2><p>Fields, full text and raw JSON</p></div></div>
          <DocumentView key={job.id} job={job} notify={notify} bare />
        </div>
      </section>

      <EmailPanel job={job} notify={notify} />

      <section className="panel screen-panel dd-timeline">
        <div className="panel-heading"><div><h2>Processing timeline</h2><p>{job.finishedAt ? `Finished in ${total}` : "In progress"}</p></div></div>
        <ol className="dd-steps">
          {STAGES.map(def => {
            const s = job.stages.find(x => x.key === def.key)!;
            const ms = s.startedAt && s.endedAt ? s.endedAt - s.startedAt : null;
            return (
              <li key={def.key} className={`dd-step lc-${s.status}`}>
                <span className="lc-dot">{s.status === "done" ? <Icon name="check" size={11} /> : s.status === "failed" ? <Icon name="close" size={11} /> : null}</span>
                <strong>{def.label}</strong>
                <span className="dd-step-time">{ms === null ? (s.status === "running" ? "Running…" : "—") : formatDuration(ms)}</span>
                {s.detail && <small title={s.detail}>{s.detail}</small>}
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
