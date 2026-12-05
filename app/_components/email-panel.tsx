"use client";

import { useState } from "react";
import type { ScanJob } from "@/lib/scan-jobs";
import { Icon } from "./icon";
import { formatDateTime } from "./job-ui";

/** Send a completed job's generated document to a client by email. */
export function EmailPanel({ job, notify }: { job: ScanJob; notify: (message: string) => void }) {
  const [to, setTo] = useState("");
  const [subject, setSubject] = useState("");
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ready = job.status === "completed" && !!job.document;

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const res = await fetch(`/api/jobs/${job.id}/email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to, subject, note }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `Email failed (HTTP ${res.status})`);
      notify(`Document emailed to ${data.sent.accepted.join(", ")}`);
      setNote("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Email failed");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="panel screen-panel email-panel">
      <div className="panel-heading">
        <div>
          <h2>Email to client</h2>
          <p>{job.lastEmail ? `Last sent ${formatDateTime(job.lastEmail.sentAt)} to ${job.lastEmail.to.join(", ")}` : "Fields in the message, transcript and JSON attached"}</p>
        </div>
      </div>
      {ready ? (
        <form className="email-form" onSubmit={send}>
          <label>To<input type="text" inputMode="email" autoComplete="email" placeholder="client@example.com, another@example.com" value={to} onChange={e => setTo(e.target.value)} required /></label>
          <label>Subject<input type="text" placeholder={`${job.document!.title} (${job.document!.documentType})`} value={subject} onChange={e => setSubject(e.target.value)} maxLength={200} /></label>
          <label>Message<textarea rows={3} placeholder="Optional note shown above the document" value={note} onChange={e => setNote(e.target.value)} maxLength={5000} /></label>
          {error && <p className="email-error"><Icon name="alert" size={13} /> {error}</p>}
          <button className="primary-button" type="submit" disabled={sending || !to.trim()}>
            <Icon name="arrow" size={14} /> {sending ? "Sending…" : "Send email"}
          </button>
        </form>
      ) : (
        <p className="lc-muted">The document can be emailed once the scan has completed.</p>
      )}
    </div>
  );
}
