"use client";

import type { ScanJob, StageKey } from "@/lib/scan-jobs";
import { useJobs } from "../_components/app-shell";
import { Icon } from "../_components/icon";
import { formatDuration } from "../_components/job-ui";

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

export function ModelStats({ model, keySet }: { model: string; keySet: boolean }) {
  const { jobs } = useJobs();
  const tasks = [
    { key: "ocr" as const, name: "Text extraction", what: "Transcribes the page image to Markdown text", stats: stageStats(jobs, "ocr") },
    { key: "generate" as const, name: "Document generation", what: "Structures the text into typed fields using the document schema", stats: stageStats(jobs, "generate") },
  ];

  return (
    <section className="screen-split">
      <div className="panel screen-panel">
        <div className="panel-heading"><div><h2>Active model</h2><p>Set with GEMINI_MODEL in .env.local</p></div></div>
        <div className="model-info"><span className="model-mark"><Icon name="spark" size={19} /></span><div><strong>{model}</strong><span>Google Gemini <i className={`status-dot ${keySet ? "" : "off"}`} /> {keySet ? "API key configured" : "API key missing"}</span></div></div>
        <dl className="lc-fields">
          <div><dt>Provider</dt><dd>Google Gemini API (@google/genai)</dd></div>
          <div><dt>Used for</dt><dd>Text extraction and document generation</dd></div>
          <div><dt>Output</dt><dd>JSON constrained to the document schema</dd></div>
        </dl>
        <p className="lc-muted">To switch models, change GEMINI_MODEL in .env.local. The server reloads it automatically in development.</p>
      </div>

      <div className="panel screen-panel">
        <div className="panel-heading"><div><h2>Performance</h2><p>From the scans currently in memory</p></div></div>
        <div className="task-list">
          {tasks.map(t => (
            <div key={t.key} className="task-card">
              <div className="task-head"><strong>{t.name}</strong><span>{t.stats.calls} {t.stats.calls === 1 ? "call" : "calls"}</span></div>
              <p>{t.what}</p>
              <div className="task-stats">
                <div><span>Avg. time</span><strong>{t.stats.avgMs === null ? "—" : formatDuration(t.stats.avgMs)}</strong></div>
                <div><span>Slowest</span><strong>{t.stats.maxMs === null ? "—" : formatDuration(t.stats.maxMs)}</strong></div>
                <div><span>Failures</span><strong className={t.stats.failed ? "lc-bad" : ""}>{t.stats.failed}</strong></div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
