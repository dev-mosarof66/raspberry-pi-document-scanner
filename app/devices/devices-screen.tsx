"use client";

import type { ScanJob } from "@/lib/scan-jobs";
import { useJobs } from "../_components/app-shell";
import { CopyCode } from "../_components/copy-code";
import { Icon } from "../_components/icon";
import { StatusPill, formatDateTime, formatDuration, jobDuration, useNow } from "../_components/job-ui";

type DeviceSummary = {
  id: string;
  jobs: ScanJob[];
  last: ScanJob;
  completed: number;
  failed: number;
  avgMs: number | null;
};

function summarize(jobs: ScanJob[]): DeviceSummary[] {
  const byDevice = new Map<string, ScanJob[]>();
  for (const job of jobs) byDevice.set(job.deviceId, [...(byDevice.get(job.deviceId) ?? []), job]);
  return [...byDevice.entries()].map(([id, list]) => {
    const done = list.filter(j => j.status === "completed");
    return {
      id,
      jobs: list,
      last: list[0],
      completed: done.length,
      failed: list.filter(j => j.status === "failed").length,
      avgMs: done.length ? done.reduce((s, j) => s + jobDuration(j, j.finishedAt!), 0) / done.length : null,
    };
  });
}

function timeAgo(ts: number, now: number) {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return formatDateTime(ts);
}

export function DevicesScreen() {
  const { jobs } = useJobs();
  const now = useNow();
  const devices = summarize(jobs);
  const host = typeof window === "undefined" ? "localhost:3001" : window.location.host;

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {devices.length} {devices.length === 1 ? "DEVICE" : "DEVICES"} SEEN</div>
          <h1>Devices</h1>
          <p className="subtitle">Raspberry Pi scanners that have sent captures to this workspace.</p>
        </div>
      </div>

      <section className="screen-split screen-split-wide">
        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>Scanner fleet <span className="count-pill">{devices.length}</span></h2><p>Built from the deviceId each upload sends</p></div></div>
          {devices.length === 0 ? (
            <p className="lc-muted">No device has sent a scan yet. Use the connection details on the right to send the first one.</p>
          ) : (
            <div className="lc-table">
              <div className="lc-row device-grid lc-head"><span>DEVICE</span><span>LAST SCAN</span><span>SCANS</span><span>SUCCESS</span><span>AVG. TIME</span><span>LAST STATUS</span></div>
              {devices.map(d => {
                const finished = d.completed + d.failed;
                const active = now > 0 && now - d.last.createdAt < 10 * 60_000;
                return (
                  <div key={d.id} className="lc-row device-grid">
                    <span className="device-name"><span className="device-icon"><Icon name="cpu" /></span><span className="lc-job"><strong>{d.id}</strong><small><i className={`status-dot ${active ? "" : "off"}`} /> {active ? "Active" : "Idle"}</small></span></span>
                    <span className="lc-cell">{timeAgo(d.last.createdAt, now)}</span>
                    <span className="lc-cell">{d.jobs.length}</span>
                    <span className="lc-cell">{finished ? `${Math.round((d.completed / finished) * 100)}%` : "—"}</span>
                    <span className="lc-cell">{d.avgMs === null ? "—" : formatDuration(d.avgMs)}</span>
                    <span><StatusPill status={d.last.status} /></span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>Connect a Raspberry Pi</h2><p>Any device that can make an HTTP request</p></div></div>
          <p className="screen-copy">Send each capture as <code>multipart/form-data</code> to the scan endpoint. The device appears here after its first upload.</p>
          <CopyCode className="screen-code" code={`curl -F "image=@page.jpg" \\\n     -F "deviceId=Scanner Pi 01" \\\n     http://${host}/api/scan`} />
          <dl className="lc-fields">
            <div><dt>image</dt><dd>The captured page: JPEG, PNG, WebP or PDF, up to 15 MB</dd></div>
            <div><dt>deviceId</dt><dd>A stable name for the device, e.g. Scanner Pi 01</dd></div>
            <div><dt>Response</dt><dd>202 with a jobId; progress streams to Live capture</dd></div>
          </dl>
          <p className="lc-muted">Live telemetry (CPU, camera status) isn&apos;t reported by devices yet, so it isn&apos;t shown here.</p>
        </div>
      </section>
    </>
  );
}
