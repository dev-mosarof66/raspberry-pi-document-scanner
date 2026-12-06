import "server-only";
import { loadImage, PdfDocument, type RGB, textWidth, wrapText } from "./pdf";
import { findBrowser, htmlToPdf } from "./pdf-browser";
import type { ScanJob } from "./scan-jobs";

/** The JSON a user downloads for a scan. */
export function documentJson(job: ScanJob) {
  return {
    id: job.id,
    deviceId: job.deviceId,
    scannedAt: new Date(job.createdAt).toISOString(),
    image: job.image?.url ?? null,
    schema: job.schema ?? null,
    ...job.document,
    text: job.text ?? null,
  };
}

/** A safe file name: "Greenleaf Cafe Receipt" → "greenleaf-cafe-receipt-JOB-5F332AA3". */
export function exportFileName(job: ScanJob, ext: "pdf" | "json") {
  const slug = (job.document?.title ?? job.fileName).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60);
  return `${slug ? `${slug}-` : ""}${job.id}.${ext}`;
}

const INK: RGB = [33, 32, 44];
const MUTED: RGB = [120, 118, 134];
const ACCENT: RGB = [98, 81, 202];
const RULE: RGB = [230, 228, 238];
const WARN: RGB = [176, 120, 40];

function formatDate(ts: number) {
  return new Date(ts).toLocaleString("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
}

async function fetchImage(url: string) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
    if (!res.ok) return null;
    return loadImage(new Uint8Array(await res.arrayBuffer()));
  } catch {
    return null;
  }
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, e) => ENTITIES[e]);

/** Lay out table rows as padded monospace columns. */
function columns(rows: string[][]) {
  const widths: number[] = [];
  for (const r of rows) r.forEach((c, i) => (widths[i] = Math.max(widths[i] ?? 0, c.length)));
  return rows.map(r => r.map((c, i) => (i === r.length - 1 ? c : c.padEnd(widths[i]))).join("   ").trimEnd()).join("\n");
}

/**
 * Turn the extracted Markdown (which may contain HTML tables from LlamaParse)
 * into plain text for the PDF: tables become aligned columns, heading and
 * emphasis markers are dropped, and paragraph gaps collapse to single lines.
 */
export function transcriptText(markdown: string) {
  const text = markdown
    .replace(/<table[\s\S]*?<\/table>/gi, table => {
      const rows = [...table.matchAll(/<tr[\s\S]*?<\/tr>/gi)].map(([tr]) =>
        [...tr.matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(([, cell]) => decode(cell.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim()));
      return `\n${columns(rows.filter(r => r.length))}\n`;
    })
    .replace(/(?:^\|.*\|[ \t]*$\n?)+/gm, block => {
      const rows = block.trim().split("\n")
        .filter(line => !/^\|[\s:|-]+\|$/.test(line.trim()))
        .map(line => line.trim().replace(/^\||\|$/g, "").split("|").map(c => c.trim()));
      return `${columns(rows)}\n`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/\*\*(.+?)\*\*|__(.+?)__/g, "$1$2");
  return decode(text).replace(/\n{2,}/g, "\n").trim();
}

/** Render a scan's generated document as a PDF: fields, summary, transcript and the original image. */
const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** The document as a printable HTML page, for the browser renderer. All job text is escaped. */
export function documentHtml(job: ScanJob) {
  const doc = job.document;
  const kicker = [doc?.documentType, job.schema && job.schema.name !== doc?.documentType ? `${job.schema.name} schema` : null].filter(Boolean).join(" · ") || "Scan";
  const meta = [`Scanned ${formatDate(job.createdAt)}`, job.deviceId, doc?.language, job.id].filter(Boolean).map(m => esc(m!)).join("<i>·</i>");
  const fields = doc
    ? (doc.fields.length
      ? `<table class="fields">${doc.fields.map(f => `<tr><th>${esc(f.label)}</th><td>${esc(f.value)}</td></tr>`).join("")}</table>`
      : `<p class="muted">No fields were found in this document.</p>`) +
      (doc.missing?.length ? `<p class="warn">Not found in the document: ${esc(doc.missing.join(", "))}</p>` : "")
    : `<p class="muted">${esc(job.error ? `This scan failed: ${job.error}` : "This scan has not finished processing yet.")}</p>`;
  const transcript = job.text?.trim() ? `<h2>Transcript</h2><pre>${esc(transcriptText(job.text))}</pre>` : "";
  // Only https images: the page has no other network access.
  const image = job.image?.url.startsWith("https://") ? `<section class="scan"><h2>Original scan</h2><img src="${esc(job.image.url)}" alt=""></section>` : "";

  return `<!DOCTYPE html>
<html lang="${doc?.language?.toLowerCase().startsWith("bengali") ? "bn" : "en"}"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: data:; style-src 'unsafe-inline'">
<title>${esc(doc?.title ?? job.fileName)}</title>
<style>
@page { size: A4; margin: 18mm 18mm 20mm;
  @bottom-left { content: "Folio · ${esc(job.id)}"; font: 7.5pt "Segoe UI", Arial, sans-serif; color: #787686; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7.5pt "Segoe UI", Arial, sans-serif; color: #787686; } }
* { box-sizing: border-box; }
body { margin: 0; font: 10pt/1.5 "Segoe UI", "Nirmala UI", "Noto Sans", "Noto Sans Bengali", Arial, sans-serif; color: #21202c; }
.kicker { font-size: 7.5pt; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; color: #6251ca; }
h1 { margin: 4px 0 6px; font-size: 20pt; line-height: 1.25; }
.summary { margin: 0 0 8px; font-size: 10.5pt; color: #504e5e; }
.meta { margin: 0; padding-bottom: 12px; border-bottom: 1px solid #e6e4ee; font-size: 8.5pt; color: #787686; }
.meta i { font-style: normal; margin: 0 8px; }
h2 { margin: 22px 0 6px; font-size: 7.5pt; letter-spacing: .06em; text-transform: uppercase; color: #787686; }
.fields { width: 100%; border-collapse: collapse; }
.fields th, .fields td { padding: 8px 0; border-bottom: 1px solid #e6e4ee; text-align: left; vertical-align: top; }
.fields th { width: 32%; padding-right: 14px; font-weight: 400; font-size: 9.5pt; color: #787686; }
.fields tr { break-inside: avoid; }
.muted { color: #787686; }
.warn { margin: 8px 0 0; font-size: 9pt; color: #b07828; }
pre { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; font: 8.5pt/1.5 Consolas, "Courier New", "Nirmala UI", monospace; color: #373644; }
.scan { break-before: page; }
.scan img { display: block; max-width: 100%; max-height: 235mm; margin: 0 auto; border: 1px solid #e6e4ee; }
</style></head><body>
<div class="kicker">${esc(kicker)}</div>
<h1>${esc(doc?.title ?? job.fileName)}</h1>
${doc?.summary ? `<p class="summary">${esc(doc.summary)}</p>` : ""}
<p class="meta">${meta}</p>
<h2>${doc ? "Fields" : "Status"}</h2>
${fields}
${transcript}
${image}
</body></html>`;
}

/**
 * Render a scan's document as a PDF. Uses a headless browser when one is
 * installed (full Unicode, any script); otherwise the built-in writer, whose
 * standard fonts only cover Latin text.
 */
export async function documentPdf(job: ScanJob): Promise<{ pdf: Buffer; renderer: "browser" | "basic" }> {
  if (findBrowser()) {
    try {
      return { pdf: await htmlToPdf(documentHtml(job)), renderer: "browser" };
    } catch (err) {
      console.error(`[pdf ${job.id}] browser rendering failed, using the basic writer:`, err);
    }
  }
  return { pdf: await basicPdf(job), renderer: "basic" };
}

/** Built-in PDF writer: no dependencies, Latin text only. */
async function basicPdf(job: ScanJob): Promise<Buffer> {
  const doc = job.document;
  const pdf = new PdfDocument({ title: doc?.title ?? job.fileName, author: job.deviceId });
  const M = 50, W = pdf.width - M * 2, BOTTOM = pdf.height - 60;
  let y = M + 6;

  const room = (h: number) => {
    if (y + h > BOTTOM) { pdf.addPage(); y = M + 6; }
  };
  const paragraph = (text: string, opts: { font?: "regular" | "bold" | "mono"; size?: number; color?: RGB; lead?: number; width?: number; x?: number } = {}) => {
    const { font = "regular", size = 10, color = INK, lead = size * 1.45, width = W, x = M } = opts;
    for (const line of wrapText(text, font, size, width)) {
      room(lead);
      y += lead;
      pdf.text(line, x, y - lead * 0.28, { font, size, color });
    }
  };
  const heading = (text: string) => {
    room(40);
    y += 22;
    pdf.text(text.toUpperCase(), M, y, { font: "bold", size: 8, color: MUTED });
    y += 8;
  };

  // Header
  pdf.text([doc?.documentType, job.schema && job.schema.name !== doc?.documentType ? `${job.schema.name} schema` : null].filter(Boolean).join("  ·  ").toUpperCase() || "SCAN", M, y, { font: "bold", size: 8, color: ACCENT });
  y += 6;
  paragraph(doc?.title ?? job.fileName, { font: "bold", size: 20, lead: 26 });
  if (doc?.summary) { y += 2; paragraph(doc.summary, { size: 10.5, color: [80, 78, 94], lead: 15 }); }
  y += 8;
  paragraph([`Scanned ${formatDate(job.createdAt)}`, job.deviceId, doc?.language, job.id].filter(Boolean).join("   ·   "), { size: 8.5, color: MUTED });
  y += 10;
  pdf.line(M, y, M + W, y, RULE);

  // Fields
  if (doc) {
    heading("Fields");
    if (!doc.fields.length) paragraph("No fields were found in this document.", { color: MUTED });
    const labelW = Math.min(170, Math.max(90, ...doc.fields.map(f => textWidth(f.label, "regular", 9.5) + 16)));
    for (const f of doc.fields) {
      const lines = wrapText(f.value, "regular", 10, W - labelW);
      const h = lines.length * 14 + 10;
      room(h);
      pdf.text(f.label, M, y + 15, { size: 9.5, color: MUTED });
      lines.forEach((line, i) => pdf.text(line, M + labelW, y + 15 + i * 14, { size: 10, color: INK }));
      y += h;
      pdf.line(M, y, M + W, y, RULE);
    }
    if (doc.missing?.length) {
      y += 6;
      paragraph(`Not found in the document: ${doc.missing.join(", ")}`, { size: 9, color: WARN });
    }
  } else {
    heading("Status");
    paragraph(job.error ? `This scan failed: ${job.error}` : "This scan has not finished processing yet.", { color: MUTED });
  }

  // Transcript
  if (job.text?.trim()) {
    heading("Transcript");
    paragraph(transcriptText(job.text), { font: "mono", size: 8.5, lead: 12.5, color: [55, 54, 68] });
  }

  // Original scan, on its own page, scaled to fit.
  const img = job.image ? await fetchImage(job.image.url) : null;
  if (img) {
    pdf.addPage();
    pdf.text("ORIGINAL SCAN", M, M + 6, { font: "bold", size: 8, color: MUTED });
    const maxW = W, maxH = BOTTOM - (M + 20);
    const scale = Math.min(maxW / img.width, maxH / img.height, 1.5);
    const w = img.width * scale, h = img.height * scale;
    pdf.rect(M + (maxW - w) / 2 - 1, M + 20 - 1, w + 2, h + 2, RULE);
    pdf.image(img, M + (maxW - w) / 2, M + 20, w, h);
  }

  // Footer on every page
  const total = pdf.pageCount;
  for (let i = 0; i < total; i++) {
    pdf.onPage(i, () => {
      pdf.line(M, pdf.height - 40, M + W, pdf.height - 40, RULE);
      pdf.text(`Folio  ·  ${job.id}`, M, pdf.height - 26, { size: 7.5, color: MUTED });
      const label = `Page ${i + 1} of ${total}`;
      pdf.text(label, M + W - textWidth(label, "regular", 7.5), pdf.height - 26, { size: 7.5, color: MUTED });
    });
  }

  return pdf.toBuffer();
}
