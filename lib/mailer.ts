import "server-only";
import nodemailer, { type Transporter } from "nodemailer";
import type { ScanJob } from "./scan-jobs";

// One transporter per process (route handlers may be bundled separately).
const g = globalThis as typeof globalThis & { __mailer?: Transporter };

function transporter(): Transporter {
  if (g.__mailer) return g.__mailer;
  const user = process.env.NODEMAILER_USER;
  const pass = process.env.NODEMAILER_PASSWORD;
  if (!user || !pass) {
    throw new Error("Email is not configured. Set NODEMAILER_USER and NODEMAILER_PASSWORD in .env.local.");
  }
  // SMTP_HOST overrides the default Gmail transport for other providers.
  g.__mailer = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT ?? 465),
        secure: (process.env.SMTP_SECURE ?? "true") !== "false",
        auth: { user, pass },
      })
    : nodemailer.createTransport({ service: "gmail", auth: { user, pass } });
  return g.__mailer;
}

const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

/** Splits "a@x.com, b@y.com" into addresses; throws on any invalid one. */
export function parseRecipients(input: unknown): string[] {
  if (typeof input !== "string") throw new Error("Enter at least one email address.");
  const list = input.split(/[,;\s]+/).map(s => s.trim()).filter(Boolean);
  if (!list.length) throw new Error("Enter at least one email address.");
  if (list.length > 10) throw new Error("Send to at most 10 addresses at a time.");
  const bad = list.find(a => !EMAIL_RE.test(a));
  if (bad) throw new Error(`"${bad}" is not a valid email address.`);
  return list;
}

function esc(s: string) {
  return s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function renderHtml(job: ScanJob, note?: string) {
  const doc = job.document!;
  const rows = doc.fields
    .map(f => `<tr><td style="padding:8px 12px;border-bottom:1px solid #eeedf2;color:#6b6879;width:38%;vertical-align:top">${esc(f.label)}</td><td style="padding:8px 12px;border-bottom:1px solid #eeedf2;color:#1e1c2b">${esc(f.value).replace(/\n/g, "<br>")}</td></tr>`)
    .join("");
  return `<!DOCTYPE html><html><body style="margin:0;background:#f6f5fa;font-family:Arial,sans-serif">
<div style="max-width:640px;margin:0 auto;padding:24px">
  <div style="background:#fff;border:1px solid #eeedf2;border-radius:10px;padding:24px">
    ${note ? `<p style="margin:0 0 18px;color:#1e1c2b;font-size:14px;line-height:1.5">${esc(note).replace(/\n/g, "<br>")}</p>` : ""}
    <div style="font-size:11px;font-weight:bold;letter-spacing:.06em;color:#7160d9;text-transform:uppercase">${esc(doc.documentType)}</div>
    <h1 style="margin:6px 0 8px;font-size:20px;color:#1e1c2b">${esc(doc.title)}</h1>
    ${doc.summary ? `<p style="margin:0 0 18px;color:#4a4757;font-size:13px;line-height:1.5">${esc(doc.summary)}</p>` : ""}
    ${rows ? `<table style="width:100%;border-collapse:collapse;font-size:13px">${rows}</table>` : `<p style="color:#92909e;font-size:13px">No fields were found.</p>`}
    ${job.image ? `<p style="margin:18px 0 0;font-size:13px"><a href="${esc(job.image.url)}" style="color:#7160d9">View the original scan</a></p>` : ""}
  </div>
  <p style="margin:14px 0 0;color:#92909e;font-size:11px;text-align:center">Reference ${esc(job.id)} · Language: ${esc(doc.language)} · The full transcript and JSON are attached.</p>
</div></body></html>`;
}

function renderText(job: ScanJob, note?: string) {
  const doc = job.document!;
  return [
    note,
    `${doc.documentType}: ${doc.title}`,
    doc.summary,
    doc.fields.map(f => `${f.label}: ${f.value}`).join("\n"),
    job.image ? `Original scan: ${job.image.url}` : "",
    `Reference ${job.id}`,
  ].filter(Boolean).join("\n\n");
}

export type SendOptions = { to: string[]; subject?: string; note?: string };

/** Emails a completed job's generated document, with the transcript and JSON attached. */
export async function sendDocumentEmail(job: ScanJob, { to, subject, note }: SendOptions) {
  if (job.status !== "completed" || !job.document) throw new Error("Only completed documents can be emailed.");
  const doc = job.document;
  const json = JSON.stringify(
    { id: job.id, scannedAt: new Date(job.createdAt).toISOString(), image: job.image?.url ?? null, ...doc, text: job.text },
    null,
    2,
  );
  const fromName = process.env.MAIL_FROM_NAME ?? "Folio Document Scanner";
  const info = await transporter().sendMail({
    from: { name: fromName, address: process.env.NODEMAILER_USER! },
    to,
    replyTo: process.env.MAIL_REPLY_TO || undefined,
    subject: subject?.trim() || `${doc.title} (${doc.documentType})`,
    text: renderText(job, note?.trim()),
    html: renderHtml(job, note?.trim()),
    attachments: [
      { filename: `${job.id}.json`, content: json, contentType: "application/json" },
      ...(job.text ? [{ filename: `${job.id}-transcript.txt`, content: job.text, contentType: "text/plain" }] : []),
    ],
  });
  return { messageId: info.messageId, accepted: (info.accepted ?? []).map(String), rejected: (info.rejected ?? []).map(String) };
}
