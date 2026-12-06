"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ScanJob } from "@/lib/scan-jobs";
import { useJobs } from "../_components/app-shell";
import { ActivityChart } from "../_components/activity-chart";
import { Icon } from "../_components/icon";
import { DocThumb, StatusPill, formatDuration, scannedLabel, useNow } from "../_components/job-ui";

/** A device counts as active if it sent a scan within this window. */
const ACTIVE_MS = 15 * 60_000;
const DAY_MS = 86_400_000;

function startOfDay(ts: number) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function greeting(hour: number) {
  return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";
}

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < DAY_MS / 1000) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

/** Smooth SVG path through points (monotone-ish cubic). */
function smoothPath(pts: { x: number; y: number }[]) {
  if (!pts.length) return "";
  let d = `M${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) {
    const p = pts[i - 1], c = pts[i], mx = (p.x + c.x) / 2;
    d += ` C${mx.toFixed(1)} ${p.y.toFixed(1)} ${mx.toFixed(1)} ${c.y.toFixed(1)} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`;
  }
  return d;
}

/** Sparkline path for a 120×30 box. */
function sparkPath(values: number[], invert = false) {
  if (values.length < 2) return "M0 27 L120 27";
  const max = Math.max(...values), min = Math.min(...values);
  const span = max - min || 1;
  return smoothPath(values.map((v, i) => {
    const t = (v - min) / span;
    return { x: (i / (values.length - 1)) * 120, y: 27 - (invert ? 1 - t : t) * 24 };
  }));
}

type Device = { id: string; jobs: ScanJob[]; lastSeen: number; completed: number; failed: number };

function summarize(jobs: ScanJob[], now: number) {
  const completed = jobs.filter(j => j.status === "completed");
  const failed = jobs.filter(j => j.status === "failed");
  const finished = completed.length + failed.length;
  const durations = completed.filter(j => j.finishedAt).map(j => j.finishedAt! - j.createdAt);
  const avgMs = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : null;

  const today = startOfDay(now);
  const days = Array.from({ length: 7 }, (_, i) => {
    const start = today - (6 - i) * DAY_MS;
    const dayJobs = jobs.filter(j => j.createdAt >= start && j.createdAt < start + DAY_MS);
    return { start, count: dayJobs.length };
  });
  const weekTotal = days.reduce((a, d) => a + d.count, 0);

  // Every day of the current month; days after today have no value yet.
  const first = new Date(today);
  first.setDate(1);
  const daysInMonth = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  const month = Array.from({ length: daysInMonth }, (_, i) => {
    const start = new Date(first.getFullYear(), first.getMonth(), i + 1).getTime();
    return { start, count: start > today ? null : jobs.filter(j => j.createdAt >= start && j.createdAt < start + DAY_MS).length };
  });

  const byDevice = new Map<string, ScanJob[]>();
  for (const j of jobs) byDevice.set(j.deviceId, [...(byDevice.get(j.deviceId) ?? []), j]);
  const devices: Device[] = [...byDevice].map(([id, list]) => ({
    id,
    jobs: list,
    lastSeen: Math.max(...list.map(j => j.createdAt)),
    completed: list.filter(j => j.status === "completed").length,
    failed: list.filter(j => j.status === "failed").length,
  })).sort((a, b) => b.lastSeen - a.lastSeen);
  const active = devices.filter(d => now - d.lastSeen < ACTIVE_MS);

  const ocrMs = jobs
    .map(j => j.stages.find(s => s.key === "ocr"))
    .filter(s => s?.status === "done" && s.startedAt && s.endedAt)
    .map(s => s!.endedAt! - s!.startedAt!);
  const avgOcrMs = ocrMs.length ? ocrMs.reduce((a, b) => a + b, 0) / ocrMs.length : null;

  return {
    completed,
    failed,
    rate: finished ? (completed.length / finished) * 100 : null,
    avgMs,
    durations,
    days,
    weekTotal,
    month,
    devices,
    active,
    avgOcrMs,
    processing: jobs.filter(j => j.status === "processing").length,
    today: jobs.filter(j => j.createdAt >= today).length,
  };
}

export default function Overview() {
  const router = useRouter();
  const { jobs, loaded } = useJobs();
  // 0 until mounted, so the server render never reads the clock.
  const now = useNow();
  const ready = loaded && now > 0;
  const s = summarize(jobs, now || 0);

  const model = jobs[0]?.model ?? "Gemini";
  const ocrEngine = jobs.find(j => j.ocrEngine)?.ocrEngine;
  const recent = jobs.slice(0, 5);
  const shownDevices = s.devices.slice(0, 4);
  const dash = (v: string) => (ready ? v : "—");

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {ready ? new Date(now).toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase() : "LOADING"}</div>
          <h1>{ready ? greeting(new Date(now).getHours()) : "Welcome"} <span className="wave">✳</span></h1>
          <p className="subtitle">{!ready ? "Connecting to the scanner…" : s.processing ? `${s.processing} ${s.processing === 1 ? "scan is" : "scans are"} processing right now.` : jobs.length ? `${s.today} ${s.today === 1 ? "scan" : "scans"} today. Here's what's happening with your documents.` : "No scans yet. Send one from a device or upload a file to get started."}</p>
        </div>
        <button className="primary-button" onClick={() => router.push("/live-capture")}><Icon name="plus" size={17} /> New scan</button>
      </div>

      <section className="metrics-grid" aria-label="Workspace metrics">
        <article className="metric-card">
          <div className="metric-top"><span>Documents scanned</span><span className="metric-icon metric-purple"><Icon name="files" size={17} /></span></div>
          <div className="metric-value">{dash(s.completed.length.toLocaleString())}</div>
          <div className="metric-foot">{ready ? `${s.today} today · ${s.weekTotal} this week` : "Waiting for data"}</div>
          <div className="sparkline purple-line"><svg viewBox="0 0 120 30" preserveAspectRatio="none"><path d={sparkPath(s.days.map(d => d.count))} /></svg></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Processing rate</span><span className="metric-icon metric-green"><Icon name="check" size={17} /></span></div>
          <div className="metric-value">{ready && s.rate !== null ? <>{s.rate.toFixed(1)}<span className="unit">%</span></> : "—"}</div>
          <div className="metric-foot">{ready ? `${s.completed.length} successful · ${s.failed.length} failed` : "Waiting for data"}</div>
          <div className="sparkline green-line"><svg viewBox="0 0 120 30" preserveAspectRatio="none"><path d={sparkPath(jobs.filter(j => j.status !== "processing").slice(0, 12).reverse().map((_, i, arr) => arr.slice(0, i + 1).filter(j => j.status === "completed").length / (i + 1)))} /></svg></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Avg. processing time</span><span className="metric-icon metric-blue"><Icon name="clock" size={17} /></span></div>
          <div className="metric-value">{ready && s.avgMs !== null ? <>{(s.avgMs / 1000).toFixed(1)} <span className="unit">sec</span></> : "—"}</div>
          <div className="metric-foot">{ready ? (s.durations.length ? `Across ${s.durations.length} completed ${s.durations.length === 1 ? "scan" : "scans"}` : "No completed scans yet") : "Waiting for data"}</div>
          <div className="sparkline blue-line"><svg viewBox="0 0 120 30" preserveAspectRatio="none"><path d={sparkPath(s.durations.slice(0, 12).reverse(), true)} /></svg></div>
        </article>
        <article className="metric-card">
          <div className="metric-top"><span>Connected devices</span><span className="metric-icon metric-orange"><Icon name="cpu" size={17} /></span></div>
          <div className="metric-value">{dash(String(s.active.length))} <span className="metric-muted">/ {dash(String(s.devices.length))}</span> {ready && s.devices.length > 0 && <span className="online-inline"><i /> {s.active.length} active</span>}</div>
          <div className="metric-foot">{!ready ? "Waiting for data" : s.devices.length ? "Active = scanned in the last 15 min" : "No device has sent a scan yet"}</div>
          <div className="device-pips">{s.devices.slice(0, 10).map(d => <i key={d.id} title={d.id} className={now - d.lastSeen < ACTIVE_MS ? "" : "pip-off"} />)}</div>
        </article>
      </section>

      <section className="content-grid">
        <div className="panel activity-panel">
          <div className="panel-heading">
            <div><h2>Scanning activity</h2><p>Scans received per day{ready ? ` · ${new Date(now).toLocaleDateString("en-US", { month: "long", year: "numeric" })}` : ""}</p></div>
          </div>
          <ActivityChart days={s.month} ready={ready} />
        </div>

        <div className="panel devices-panel">
          <div className="panel-heading">
            <div><h2>Device activity</h2><p>{s.devices.length ? `${s.devices.length} ${s.devices.length === 1 ? "device has" : "devices have"} sent scans` : "Devices appear after their first scan"}</p></div>
            <button className="text-action" onClick={() => router.push("/devices")}>View all <Icon name="arrow" size={14} /></button>
          </div>
          <div className="device-list">
            {shownDevices.length ? shownDevices.map(d => {
              const isActive = now - d.lastSeen < ACTIVE_MS;
              const finished = d.completed + d.failed;
              const pct = finished ? Math.round((d.completed / finished) * 100) : 0;
              return (
                <div key={d.id} className={`device-row ${isActive ? "" : "offline-row"}`}>
                  <span className="device-icon"><Icon name="cpu" /></span>
                  <div className="device-info">
                    <strong>{d.id}</strong>
                    <span><i className={`status-dot ${isActive ? "" : "off"}`} /> {isActive ? "Active" : "Idle"} <b>·</b> Last scan {ago(now - d.lastSeen)}</span>
                  </div>
                  <div className="device-health">
                    <span>{d.jobs.length} {d.jobs.length === 1 ? "scan" : "scans"}</span>
                    <strong className={finished ? "" : "muted-value"}>{finished ? `${pct}%` : "—"}</strong>
                    <div className="mini-bar"><i className={!finished ? "bar-off" : pct < 80 ? "bar-warn" : ""} style={{ width: `${pct}%` }} /></div>
                  </div>
                </div>
              );
            }) : <p className="lc-muted" style={{ padding: "18px 0" }}>{ready ? "No device has sent a scan yet. Point a Raspberry Pi at /api/scan to see it here." : "Loading…"}</p>}
          </div>
          <button className="add-device" onClick={() => router.push("/devices")}><Icon name="plus" size={16} /> Connect a device</button>
        </div>
      </section>

      <section className="panel documents-panel">
        <div className="panel-heading">
          <div><h2>Recent documents {jobs.length > 0 && <span className="count-pill">{jobs.length}</span>}</h2><p>Your latest scans and their status</p></div>
          <div className="document-actions">
            <button className="text-action" onClick={() => router.push("/documents")}>View all <Icon name="arrow" size={14} /></button>
          </div>
        </div>
        <div className="document-table">
          <div className="table-head"><span>DOCUMENT</span><span>TYPE</span><span>SCANNED</span><span>DEVICE</span><span>STATUS</span><span /></div>
          {recent.length ? recent.map((job, i) => {
            const title = job.document?.title ?? (job.status === "processing" ? "Processing…" : job.fileName);
            return (
              <div className="table-row" key={job.id}>
                <div className="doc-name">
                  <DocThumb title={job.document?.title ?? job.fileName} index={i} />
                  <span className="doc-title"><strong>{title}</strong><small>{job.id}</small></span>
                </div>
                <span className="doc-type">{job.document?.documentType ?? "—"}</span>
                <span className="doc-time">{ready ? scannedLabel(job.createdAt, now) : ""}</span>
                <span className="doc-device">{job.deviceId}</span>
                <span><StatusPill status={job.status} /></span>
                <Link className="row-action" aria-label={`Open ${title}`} href={`/documents/${job.id}`}><Icon name="chevron" size={17} /></Link>
              </div>
            );
          }) : <p className="lc-muted" style={{ padding: "18px 0" }}>{loaded ? "No scans yet." : "Loading…"}</p>}
        </div>
        <button className="mobile-view-all" onClick={() => router.push("/documents")}>View all documents <Icon name="arrow" size={14} /></button>
      </section>

      <section className="bottom-grid">
        <div className="panel model-panel">
          <div className="panel-heading"><div><h2>AI model performance</h2><p>Active extraction engine</p></div></div>
          <div className="model-info">
            <span className="model-mark"><Icon name="spark" size={19} /></span>
            <div><strong>{model}</strong><span>{ocrEngine ? `Structuring · OCR by ${ocrEngine}` : "OCR and structuring"} <i className="status-dot" /> Active</span></div>
          </div>
          <div className="model-stats">
            <div>
              <span>Success rate</span>
              <strong>{ready && s.rate !== null ? `${s.rate.toFixed(1)}%` : "—"}</strong>
              <div className="progress-track"><i style={{ width: `${s.rate ?? 0}%` }} /></div>
            </div>
            <div>
              <span>Avg. text extraction</span>
              <strong>{ready && s.avgOcrMs !== null ? formatDuration(s.avgOcrMs) : "—"}</strong>
              {/* Bar is relative to a 10 s budget. */}
              <div className="progress-track cool"><i style={{ width: `${s.avgOcrMs ? Math.min(100, (s.avgOcrMs / 10_000) * 100) : 0}%` }} /></div>
            </div>
          </div>
          <button className="model-link" onClick={() => router.push("/models")}>Model details <Icon name="arrow" size={14} /></button>
        </div>
        <div className="panel capture-panel">
          <div className="capture-copy">
            <span className="capture-kicker"><i /> {s.processing ? `${s.processing} PROCESSING` : "READY TO SCAN"}</span>
            <h2>Everything in<br />one clear shot.</h2>
            <p>Send a capture from a connected Raspberry Pi, or upload an image to watch it processed live.</p>
            <button className="capture-button" onClick={() => router.push("/live-capture")}><Icon name="camera" size={16} />Open live capture<Icon name="arrow" size={14} /></button>
          </div>
          <div className="capture-illustration">
            <div className="glow-orb" />
            <div className="scan-frame"><span className="corner tl" /><span className="corner tr" /><span className="corner bl" /><span className="corner br" /><div className="paper"><i /><i /><i /><i /><b /></div></div>
            <div className="scan-rays">✳</div>
          </div>
        </div>
      </section>
    </>
  );
}
