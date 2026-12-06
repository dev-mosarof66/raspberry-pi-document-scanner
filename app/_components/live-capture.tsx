"use client";

import Link from "next/link";
import { useRef, useState, type DragEvent } from "react";
import { STAGES, type JobStage, type ScanJob } from "@/lib/scan-jobs";
import { useJobs, useNotify } from "./app-shell";
import { CopyCode } from "./copy-code";
import { Icon } from "./icon";
import { DocThumb, DocumentView, StatusPill, formatDuration, formatSize, formatTime, isSameDay, jobDuration, scannedLabel, useNow } from "./job-ui";

function stageDuration(stage: JobStage, now: number) {
  if (!stage.startedAt) return null;
  return (stage.endedAt ?? now) - stage.startedAt;
}

/** SVG path (120×30 box, like the Overview sparklines) for a series of durations, oldest first. */
function buildSparkline(values: number[]) {
  if (values.length < 2) return null;
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  return values
    .map((v, i) => `${i ? "L" : "M"}${((i / (values.length - 1)) * 120).toFixed(1)} ${(27 - ((v - min) / range) * 24).toFixed(1)}`)
    .join(" ");
}

export function LiveCapture() {
  const { jobs, connection } = useJobs();
  const notify = useNotify();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  // The live panels show only a scan that is being processed right now; otherwise they're idle.
  const active = jobs.find(j => j.status === "processing");
  const anyProcessing = Boolean(active);
  const now = useNow(anyProcessing);

  const todays = now ? jobs.filter(j => isSameDay(j.createdAt, now)) : [];
  const processing = jobs.filter(j => j.status === "processing");
  const completed = jobs.filter(j => j.status === "completed");
  const failed = jobs.filter(j => j.status === "failed");
  const finished = [...completed, ...failed];
  const successRate = finished.length ? Math.round((completed.length / finished.length) * 100) : 0;
  const retriable = failed.filter(j => j.image).length;
  const devices = [...new Set(jobs.map(j => j.deviceId))];
  const durations = completed.map(j => jobDuration(j, now));
  const avgMs = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const sparkline = buildSparkline(completed.slice(0, 12).reverse().map(j => jobDuration(j, now)));

  async function upload(file: File) {
    const form = new FormData();
    form.append("image", file);
    form.append("deviceId", "Browser upload");
    setUploading(true);
    try {
      const res = await fetch("/api/scan", { method: "POST", body: form });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      notify(`${data.jobId} received, processing started`);
    } catch (err) {
      notify(`Upload failed: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setUploading(false);
    }
  }

  async function retry(job: ScanJob) {
    try {
      const res = await fetch(`/api/jobs/${job.id}/retry`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      notify(`Retrying ${job.id}`);
    } catch (err) {
      notify(`Retry failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }

  function onDrop(e: DragEvent) {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files[0];
    if (file) void upload(file);
  }

  const dropProps = {
    onDragOver: (e: DragEvent) => { e.preventDefault(); setDragging(true); },
    onDragLeave: () => setDragging(false),
    onDrop,
  };

  const connectionLabel = { connecting: "CONNECTING", live: "LIVE", reconnecting: "RECONNECTING" }[connection];

  return (
    <div className="lc">
      <input ref={fileInput} type="file" accept="image/*,application/pdf" hidden onChange={e => { const f = e.target.files?.[0]; if (f) void upload(f); e.target.value = ""; }} />

      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className={`lc-conn lc-conn-${connection}`} /> {connectionLabel} · RASPBERRY PI PIPELINE</div>
          <h1>Live capture</h1>
          <p className="subtitle">Watch each scan move from the device to a finished document, as it happens.</p>
        </div>
        <button className="primary-button" disabled={uploading} onClick={() => fileInput.current?.click()}>
          <Icon name="upload" size={16} /> {uploading ? "Uploading…" : "Upload test scan"}
        </button>
      </div>

      <section className="metrics-grid lc-metrics" aria-label="Live pipeline summary">
        <article className="metric-card">
          <div className="metric-top"><span>In progress</span><span className="metric-icon metric-purple"><Icon name="scan" size={17} /></span></div>
          <div className="metric-value">{processing.length} {processing.length > 0 && <span className="online-inline"><i /> live</span>}</div>
          <div className="metric-foot">{devices.length ? `${devices.length} ${devices.length === 1 ? "device" : "devices"} sent scans` : "Waiting for a device"}</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Completed</span><span className="metric-icon metric-green"><Icon name="check" size={17} /></span></div>
          <div className="metric-value">{completed.length} {finished.length > 0 && <span className="metric-change positive">{successRate}%</span>}</div>
          <div className="metric-foot">{finished.length ? `${successRate}% success · ${failed.length} failed` : "No finished scans yet"}</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Failed</span><span className="metric-icon metric-orange"><Icon name="alert" size={17} /></span></div>
          <div className="metric-value">{failed.length}</div>
          <div className="metric-foot">{failed.length ? `${retriable} can be retried` : "No failures"}</div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Avg. end-to-end</span><span className="metric-icon metric-blue"><Icon name="clock" size={17} /></span></div>
          <div className="metric-value">{completed.length ? <>{(avgMs / 1000).toFixed(1)} <span className="unit">sec</span></> : <span className="metric-muted">—</span>}</div>
          <div className="metric-foot">{completed.length ? `Fastest ${formatDuration(Math.min(...durations))} · slowest ${formatDuration(Math.max(...durations))}` : "Upload to device → document"}</div>
          {sparkline && <div className="sparkline blue-line"><svg viewBox="0 0 120 30" preserveAspectRatio="none"><path d={sparkline} /></svg></div>}
        </article>
      </section>

      <section className="lc-grid">
        <div className={`panel lc-panel lc-preview ${dragging ? "lc-dragging" : ""}`} {...dropProps}>
          <div className="panel-heading">
            <div><h2>Capture</h2><p>{active ? active.deviceId : "No active scan"}</p></div>
            {active ? <span className="lc-follow"><i /> Live</span> : <span className="status-pill idle"><i />Idle</span>}
          </div>
          {active ? (
            <>
              <div className="lc-image lc-scanning">
                {active.image ? (
                  // Cloudinary already serves an optimised file; next/image would need remotePatterns config.
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={active.image.url} alt={`Scan ${active.id}`} />
                ) : (
                  <div className="lc-image-placeholder"><Icon name="image" size={26} /><span>{active.stages.find(s => s.key === "stored")?.status === "failed" ? "Image could not be stored" : "Storing image…"}</span></div>
                )}
                <i className="lc-scanline" />
              </div>
              <dl className="lc-meta">
                <div><dt>File</dt><dd title={active.fileName}>{active.fileName}</dd></div>
                <div><dt>Size</dt><dd>{formatSize(active.sizeBytes)}</dd></div>
                <div><dt>Received</dt><dd>{formatTime(active.createdAt)}</dd></div>
                <div><dt>Model</dt><dd>{active.model}</dd></div>
              </dl>
            </>
          ) : (
            <>
              <div className="lc-image lc-image-idle">
                <div className="lc-frame"><span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" /><Icon name="camera" size={26} /></div>
                <strong>Waiting for a capture</strong>
                <span>Drop an image here, or send one from a device</span>
              </div>
              <CopyCode className="lc-code-small" code={`curl -H "Authorization: Bearer $FOLIO_KEY" \\
     -F "image=@page.jpg" \\
     -F "deviceId=Scanner Pi 01" \\
     http://${typeof window === "undefined" ? "localhost:3001" : window.location.host}/api/scan`} />
            </>
          )}
        </div>

        <div className={`panel lc-panel lc-pipeline ${active ? "" : "lc-inactive"}`}>
          <div className="panel-heading">
            <div><h2>Processing {active && <span className="count-pill">{active.id}</span>}</h2><p>{active ? `${active.retryCount ? `Retry ${active.retryCount} · ` : ""}Started ${formatTime(active.createdAt)}` : "Pipeline inactive"}</p></div>
            {active ? <StatusPill status={active.status} /> : <span className="status-pill idle"><i />Idle</span>}
          </div>
          <div className="lc-total"><span>Elapsed</span><strong>{active ? formatDuration(jobDuration(active, now)) : "—"}</strong></div>
          <ol className="lc-stages">
            {STAGES.map(def => {
              const stage = active?.stages.find(s => s.key === def.key) ?? { key: def.key, status: "pending" as const };
              const ms = active ? stageDuration(stage, now) : null;
              return (
                <li key={def.key} className={`lc-stage lc-${stage.status}`}>
                  <span className="lc-dot">{stage.status === "done" ? <Icon name="check" size={11} /> : stage.status === "failed" ? <Icon name="close" size={11} /> : null}</span>
                  <div className="lc-stage-copy"><strong>{def.label}</strong><span>{stage.detail ?? def.hint}</span></div>
                  <span className="lc-stage-time">{ms === null ? "" : stage.status === "running" ? `${formatDuration(ms)}…` : formatDuration(ms)}</span>
                </li>
              );
            })}
          </ol>
          {active?.warning && (
            <div className="lc-alert lc-alert-warn"><Icon name="alert" size={15} /><div><strong>Heads up</strong><span>{active.warning}</span></div></div>
          )}
        </div>

        <div className={`panel lc-panel lc-document ${active ? "" : "lc-inactive"}`}>
          {active ? <DocumentView key={active.id} job={active} notify={notify} /> : (
            <>
              <div className="panel-heading"><div><h2>Generated document</h2><p>Appears while a scan is processed</p></div></div>
              <div className="lc-skeleton lc-skeleton-idle" aria-hidden>
                <span className="lc-doc-type">Nothing in progress</span>
                <i style={{ width: "62%" }} /><i style={{ width: "88%" }} /><i style={{ width: "74%" }} /><i style={{ width: "80%" }} /><i style={{ width: "45%" }} />
              </div>
              <p className="lc-muted">Finished documents are in the list below and in Documents.</p>
            </>
          )}
        </div>
      </section>

      <section className="panel lc-queue">
        <div className="panel-heading"><div><h2>Today&apos;s scans <span className="count-pill">{todays.length}</span></h2><p>Scans received today · open one to see its details</p></div></div>
        <div className="document-table">
          <div className="table-head"><span>DOCUMENT</span><span>TYPE</span><span>SCANNED</span><span>DEVICE</span><span>STATUS</span><span /></div>
          {todays.length === 0 && <p className="lc-muted" style={{ padding: "18px 0" }}>No scans yet today.</p>}
          {todays.map((job, i) => {
            const title = job.document?.title ?? job.fileName;
            const running = STAGES.find(def => job.stages.find(s => s.key === def.key)?.status === "running");
            const sub = job.status === "failed"
              ? job.error ?? "Processing failed"
              : job.status === "processing"
                ? `${running ? `${running.label}…` : "Queued…"} · ${formatDuration(jobDuration(job, now))}`
                : `${job.id} · ${formatDuration(jobDuration(job, now))}`;
            const cells = (
              <>
                <div className="doc-name">
                  <DocThumb title={title} index={i} />
                  <span className="doc-title"><strong>{job.status === "processing" && !job.document ? "Processing…" : title}</strong><small className={job.status === "failed" ? "doc-sub-bad" : ""} title={sub}>{sub}</small></span>
                </div>
                <span className="doc-type">{job.document?.documentType ?? "—"}</span>
                <span className="doc-time">{scannedLabel(job.createdAt, now)}</span>
                <span className="doc-device">{job.deviceId}</span>
                <span><StatusPill status={job.status} /></span>
              </>
            );
            const rowClass = `table-row ${job.id === active?.id ? "table-row-selected" : ""}`;
            // Failed scans have nothing to open yet, so they offer Retry instead of a link.
            return job.status === "failed" ? (
              <div key={job.id} className={rowClass}>
                {cells}
                <button className="row-action" disabled={!job.image} aria-label={`Retry ${job.id}`} title={job.image ? `Retry ${job.id}` : "The image wasn't stored, so this scan can't be retried"} onClick={() => void retry(job)}><Icon name="retry" size={14} /></button>
              </div>
            ) : (
              <Link key={job.id} href={`/documents/${job.id}`} className={rowClass} aria-label={`Open ${title}`}>
                {cells}
                <span className="row-action"><Icon name="chevron" size={17} /></span>
              </Link>
            );
          })}
        </div>
      </section>
    </div>
  );
}
