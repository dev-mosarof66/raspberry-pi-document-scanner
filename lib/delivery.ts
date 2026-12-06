import "server-only";
import { deliveryRecipients } from "./auth";
import { documentJson, documentPdf, exportFileName } from "./document-export";
import { GEMINI_MODEL, getGemini } from "./gemini";
import { getJob, updateJob } from "./job-store";
import { type MailAttachment, mailConfigured, sendMail } from "./mailer";
import type { ScanJob } from "./scan-jobs";
import { getWorkspace } from "./workspace";
import type { Workspace } from "./workspace-options";
import { buildXlsx, type Cell, type Sheet } from "./xlsx";

// After a scan finishes, email the result to every opted-in account: a short
// message written by Gemini for that document, with the PDF, the JSON and,
// when the document has list data (line items and the like), an Excel file.

const humanize = (key: string) => key.replace(/[_-]+/g, " ").replace(/^\w/, c => c.toUpperCase());

/** List fields from a custom schema's typed data, e.g. line_items: [...]. */
function listData(job: ScanJob): { key: string; label: string; items: unknown[] }[] {
  const data = job.document?.data;
  if (!data) return [];
  return Object.entries(data)
    .filter((e): e is [string, unknown[]] => Array.isArray(e[1]) && e[1].length > 0)
    .map(([key, items]) => ({ key, label: humanize(key), items }));
}

/** Excel workbook: a Fields sheet plus one sheet per list. Null when the document has no list data. */
export function documentXlsx(job: ScanJob): Uint8Array | null {
  const doc = job.document;
  const lists = listData(job);
  if (!doc || lists.length === 0) return null;
  const sheets: Sheet[] = [{
    name: "Fields",
    widths: [28, 60],
    rows: [["Field", "Value"], ["Document type", doc.documentType], ["Title", doc.title], ...doc.fields.map(f => [f.label, f.value] as Cell[])],
  }];
  for (const list of lists) {
    const objects = list.items.every(i => i && typeof i === "object" && !Array.isArray(i));
    if (objects) {
      const cols = [...new Set(list.items.flatMap(i => Object.keys(i as object)))];
      sheets.push({
        name: list.label,
        widths: cols.map(() => 22),
        rows: [cols.map(humanize), ...list.items.map(i => cols.map(c => cellValue((i as Record<string, unknown>)[c])))],
      });
    } else {
      sheets.push({ name: list.label, widths: [6, 70], rows: [["#", list.label], ...list.items.map((v, n) => [n + 1, cellValue(v)] as Cell[])] });
    }
  }
  return buildXlsx(sheets);
}

function cellValue(v: unknown): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "string" || typeof v === "boolean") return String(v);
  return JSON.stringify(v);
}

type Composed = { subject: string; body: string };

/** A short email for this document, written by Gemini. Falls back to a plain template if that fails. */
async function composeEmail(job: ScanJob, attachmentNames: string[], workspace: Workspace | null): Promise<Composed> {
  const signOff = workspace?.name ?? "Folio";
  const doc = job.document!;
  const fallback: Composed = {
    subject: `${doc.title} (${doc.documentType})`,
    body: [
      `The scan from ${job.deviceId} has been processed.`,
      doc.summary,
      doc.fields.slice(0, 8).map(f => `${f.label}: ${f.value}`).join("\n"),
      `Attached: ${attachmentNames.join(", ")}.`,
      signOff,
    ].filter(Boolean).join("\n\n"),
  };
  try {
    const facts = {
      documentType: doc.documentType,
      title: doc.title,
      language: doc.language,
      summary: doc.summary,
      fields: doc.fields.slice(0, 30),
      missingFields: doc.missing ?? [],
      scannedBy: job.deviceId,
      attachments: attachmentNames,
    };
    const sender = workspace ? { workspace: workspace.name, businessType: workspace.businessType, country: workspace.country } : null;
    const response = await (await getGemini(job.workspaceId)).models.generateContent({
      model: GEMINI_MODEL,
      contents:
        "Write a short, friendly, professional email that delivers the result of a scanned document to its recipient. " +
        "Write in English, but copy names, numbers and other values exactly as they appear. " +
        "Open with one sentence on what the document is, then list the 3 to 6 most useful values as short lines " +
        "('Label: value'), then mention that the full document is attached and name the attachments. " +
        "If required fields are missing, say which in one sentence. No greeting name, no placeholders, no markdown, " +
        `and sign off as '${signOff}'. ` +
        (sender ? "The sender is the business described under 'sender'; use it only to choose a fitting tone. " : "") +
        "Use only the facts below.\n\n" + JSON.stringify({ sender, document: facts }),
      config: {
        responseMimeType: "application/json",
        responseJsonSchema: {
          type: "object",
          properties: {
            subject: { type: "string", description: "Under 80 characters, names the document" },
            body: { type: "string", description: "Plain text email body, short paragraphs separated by blank lines" },
          },
          required: ["subject", "body"],
        },
      },
    });
    const out = JSON.parse(response.text ?? "") as Partial<Composed>;
    if (typeof out.subject !== "string" || !out.subject.trim() || typeof out.body !== "string" || !out.body.trim()) return fallback;
    return { subject: out.subject.trim().slice(0, 150), body: out.body.trim().slice(0, 5000) };
  } catch (err) {
    console.error(`[delivery ${job.id}] Gemini couldn't write the email, using the template:`, err);
    return fallback;
  }
}

const escHtml = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function emailHtml(job: ScanJob, body: string, workspace: Workspace | null) {
  const paragraphs = body.split(/\n{2,}/).map(p => `<p style="margin:0 0 14px;line-height:1.55">${escHtml(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<!DOCTYPE html><html><body style="margin:0;background:#f6f5fa;font-family:Arial,sans-serif">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#fff;border:1px solid #eeedf2;border-radius:10px;padding:24px;color:#1e1c2b;font-size:14px">${paragraphs}
    ${job.image ? `<p style="margin:4px 0 0;font-size:13px"><a href="${escHtml(job.image.url)}" style="color:#6251ca">View the original scan</a></p>` : ""}
  </div>
  <p style="margin:14px 0 0;color:#92909e;font-size:11px;text-align:center">Reference ${escHtml(job.id)} · Sent automatically by Folio${workspace ? ` for ${escHtml(workspace.name)}` : ""}. Turn these emails off in Settings.</p>
</div></body></html>`;
}

/**
 * Emails a completed job's document to every opted-in account and records the
 * outcome on the job. Never throws: a failed email doesn't fail the scan.
 */
export async function deliverJob(jobId: string): Promise<void> {
  const job = getJob(jobId);
  if (!job || job.status !== "completed" || !job.document) return;
  const record = (delivery: ScanJob["delivery"]) => updateJob(jobId, { delivery });

  try {
    if (!mailConfigured()) {
      record({ status: "skipped", to: [], at: Date.now(), error: "Email isn't configured (NODEMAILER_USER / NODEMAILER_PASSWORD)." });
      return;
    }
    const to = await deliveryRecipients(job.workspaceId);
    if (to.length === 0) {
      record({ status: "skipped", to: [], at: Date.now(), error: "No one in this workspace has email delivery turned on." });
      return;
    }
    record({ status: "sending", to, at: Date.now() });

    const attachments: MailAttachment[] = [];
    const { pdf } = await documentPdf(job);
    attachments.push({ filename: exportFileName(job, "pdf"), content: pdf, contentType: "application/pdf" });
    attachments.push({ filename: exportFileName(job, "json"), content: JSON.stringify(documentJson(job), null, 2), contentType: "application/json" });
    const xlsx = documentXlsx(job);
    if (xlsx) {
      attachments.push({ filename: exportFileName(job, "json").replace(/\.json$/, ".xlsx"), content: xlsx, contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    }

    const names = attachments.map(a => a.filename);
    const workspace = await getWorkspace(job.workspaceId).catch(() => null);
    const { subject, body } = await composeEmail(job, names, workspace);
    const sent = await sendMail({ to, subject, text: `${body}\n\nReference ${job.id}`, html: emailHtml(job, body, workspace), attachments });
    record({ status: "sent", to: sent.accepted.length ? sent.accepted : to, at: Date.now(), subject, attachments: names });
  } catch (err) {
    console.error(`[delivery ${jobId}] failed:`, err);
    record({ status: "failed", to: [], at: Date.now(), error: err instanceof Error ? err.message : "Email could not be sent." });
  }
}
