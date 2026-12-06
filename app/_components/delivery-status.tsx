"use client";

import { useState } from "react";
import type { ScanJob } from "@/lib/scan-jobs";
import { Icon } from "./icon";
import { formatDateTime } from "./job-ui";

/** Read-only status of the automatic email for a finished scan, with a Resend button. */
export function DeliveryStatus({ job, notify }: { job: ScanJob; notify: (message: string) => void }) {
  const [busy, setBusy] = useState(false);
  if (job.status !== "completed" || !job.document) return null;
  const d = job.delivery;

  async function resend() {
    setBusy(true);
    try {
      const res = await fetch(`/api/jobs/${job.id}/deliver`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      notify("Sending the email again…");
    } catch (err) {
      notify(`Couldn't resend: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setBusy(false);
    }
  }

  const tone = !d ? "pending" : d.status === "sent" ? "ok" : d.status === "sending" ? "pending" : "bad";
  const title = !d ? "Waiting to send" : d.status === "sent" ? "Emailed" : d.status === "sending" ? "Sending…" : d.status === "skipped" ? "Not sent" : "Email failed";
  const detail = !d
    ? "The email goes out right after processing."
    : d.status === "sent"
      ? `${formatDateTime(d.at)} to ${d.to.join(", ")}${d.attachments?.length ? ` · ${d.attachments.length} attachments` : ""}`
      : d.status === "sending" ? `To ${d.to.join(", ")}` : d.error ?? "";

  return (
    <div className={`delivery-status delivery-${tone}`}>
      <span className="delivery-icon"><Icon name={tone === "bad" ? "alert" : tone === "ok" ? "check" : "mail"} size={15} /></span>
      <div className="delivery-copy">
        <strong>{title}{d?.subject && d.status === "sent" ? <span> · “{d.subject}”</span> : null}</strong>
        <small title={detail}>{detail}</small>
      </div>
      <button className="filter-button" disabled={busy || d?.status === "sending"} onClick={() => void resend()}><Icon name="retry" size={13} /> {d?.status === "sent" ? "Resend" : "Send now"}</button>
    </div>
  );
}
