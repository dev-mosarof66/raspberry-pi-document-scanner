"use client";

import { useState } from "react";
import Link from "next/link";
import type { ScanJob, StageKey } from "@/lib/scan-jobs";
import { useJobs, useNotify } from "../_components/app-shell";
import { Icon } from "../_components/icon";
import { formatDuration } from "../_components/job-ui";

type EngineId = "gemini" | "llamaparse";
type Engine = { id: EngineId; name: string; model: string; available: boolean; missing?: string };

const ENGINE_COPY: Record<EngineId, { what: string; best: string }> = {
  gemini: { what: "Multimodal model that reads the photo and transcribes it as Markdown.", best: "Fast, handles handwriting and mixed languages" },
  llamaparse: { what: "LlamaIndex's document parser, built for layout, tables and forms.", best: "Structured pages: tables, multi-column, forms" },
};

function stageStats(jobs: ScanJob[], key: StageKey) {
  const stages = jobs.map(j => j.stages.find(s => s.key === key)!).filter(s => s.status === "done" || s.status === "failed");
  const done = stages.filter(s => s.status === "done" && s.startedAt && s.endedAt);
  const times = done.map(s => s.endedAt! - s.startedAt!);
  return {
    calls: stages.length,
    failed: stages.length - done.length,
    avgMs: times.length ? times.reduce((a, b) => a + b, 0) / times.length : null,
    maxMs: times.length ? Math.max(...times) : null,
  };
}

function Stats({ stats }: { stats: ReturnType<typeof stageStats> }) {
  return (
    <div className="task-stats">
      <div><span>Avg. time</span><strong>{stats.avgMs === null ? "—" : formatDuration(stats.avgMs)}</strong></div>
      <div><span>Slowest</span><strong>{stats.maxMs === null ? "—" : formatDuration(stats.maxMs)}</strong></div>
      <div><span>Failures</span><strong className={stats.failed ? "lc-bad" : ""}>{stats.failed}</strong></div>
    </div>
  );
}

export function ModelStats({ initialEngine, engines, geminiModel, geminiReady }: { initialEngine: EngineId; engines: Engine[]; geminiModel: string; geminiReady: boolean }) {
  const { jobs } = useJobs();
  const notify = useNotify();
  const [engine, setEngine] = useState<EngineId>(initialEngine);
  const [saving, setSaving] = useState<EngineId | null>(null);

  async function choose(next: Engine) {
    if (next.id === engine || saving) return;
    setSaving(next.id);
    try {
      const res = await fetch("/api/models", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ocrEngine: next.id }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setEngine(data.ocrEngine);
      notify(`New scans will use ${next.name} for text extraction`);
    } catch (err) {
      notify(`Couldn't switch: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setSaving(null);
    }
  }

  // Jobs from before the engine was recorded used Gemini.
  const jobsFor = (id: EngineId) => jobs.filter(j => (j.ocrEngine ?? "Google Gemini").toLowerCase().startsWith(id === "gemini" ? "google gemini" : "llamaparse"));

  return (
    <>
      <section className="panel screen-panel">
        <div className="panel-heading"><div><h2>Text extraction engine</h2><p>Used for every new scan · retries use the engine selected at the time</p></div></div>
        <div className="engine-grid" role="radiogroup" aria-label="Text extraction engine">
          {engines.map(e => {
            const selected = e.id === engine;
            return (
              <button key={e.id} role="radio" aria-checked={selected} className={`engine-card ${selected ? "selected" : ""}`} disabled={!e.available || saving !== null} onClick={() => choose(e)}>
                <div className="engine-top">
                  <span className="model-mark"><Icon name={e.id === "gemini" ? "spark" : "files"} size={18} /></span>
                  <div className="engine-name"><strong>{e.name}</strong><span>{e.model}</span></div>
                  <span className={`engine-radio ${selected ? "on" : ""}`}>{selected && <Icon name="check" size={11} />}</span>
                </div>
                <p>{ENGINE_COPY[e.id].what}</p>
                <div className="engine-foot">
                  <span>{ENGINE_COPY[e.id].best}</span>
                  {e.available
                    ? <span className="engine-status"><i className="status-dot" /> {saving === e.id ? "Switching…" : selected ? "Active" : "Ready"}</span>
                    : <span className="engine-status off"><i className="status-dot off" /> Add {e.missing} in <Link href="/settings#api-keys">Settings</Link></span>}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="screen-split engine-perf">
        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>Text extraction</h2><p>Performance by engine, from saved scans</p></div></div>
          <div className="task-list">
            {engines.map(e => {
              const stats = stageStats(jobsFor(e.id), "ocr");
              return (
                <div key={e.id} className="task-card">
                  <div className="task-head"><strong>{e.name}</strong><span>{stats.calls} {stats.calls === 1 ? "scan" : "scans"}</span></div>
                  <p>{e.model}</p>
                  <Stats stats={stats} />
                </div>
              );
            })}
          </div>
        </div>
        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>Document generation</h2><p>Always Gemini · set GEMINI_MODEL in .env.local</p></div></div>
          <div className="model-info"><span className="model-mark"><Icon name="spark" size={19} /></span><div><strong>{geminiModel}</strong><span>Google Gemini <i className={`status-dot ${geminiReady ? "" : "off"}`} /> {geminiReady ? "API key configured" : "API key missing"}</span></div></div>
          <div className="task-list">
            <div className="task-card">
              <div className="task-head"><strong>Structuring</strong><span>{stageStats(jobs, "generate").calls} scans</span></div>
              <p>Turns the extracted text into typed fields using the document schema</p>
              <Stats stats={stageStats(jobs, "generate")} />
            </div>
          </div>
        </div>
      </section>
    </>
  );
}
