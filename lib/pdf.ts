import "server-only";
import { deflateSync, inflateSync } from "node:zlib";

// A small PDF writer: text in the standard PDF fonts, lines, rectangles and
// JPEG/PNG images. No dependencies; enough for generated document exports.

export type FontName = "regular" | "bold" | "mono";
export type RGB = [number, number, number];

const FONT_RESOURCE: Record<FontName, { id: string; base: string }> = {
  regular: { id: "F1", base: "Helvetica" },
  bold: { id: "F2", base: "Helvetica-Bold" },
  mono: { id: "F3", base: "Courier" },
};

// Advance widths (1/1000 em) for ASCII 32–126, from the standard Helvetica AFM files.
const HELVETICA = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const HELVETICA_BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

// Characters outside Latin-1 that WinAnsiEncoding still has.
const WIN_ANSI: Record<string, number> = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99 };

/** Encode text for WinAnsiEncoding; characters the standard fonts can't show become "?". */
function winAnsi(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC")) {
    const code = ch.codePointAt(0)!;
    if (code === 9) out.push(32);
    else if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) out.push(code);
    else if (WIN_ANSI[ch]) out.push(WIN_ANSI[ch]);
    else if (code >= 32) out.push(63);
  }
  return out;
}

/** Width of text in points. */
export function textWidth(text: string, font: FontName, size: number) {
  if (font === "mono") return winAnsi(text).length * 0.6 * size;
  const table = font === "bold" ? HELVETICA_BOLD : HELVETICA;
  return winAnsi(text).reduce((w, c) => w + (c >= 32 && c <= 126 ? table[c - 32] : 556), 0) * size / 1000;
}

/** Break text into lines no wider than `width`, keeping paragraph breaks. Long words are split. */
export function wrapText(text: string, font: FontName, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!para.trim()) { lines.push(""); continue; }
    // A line that already fits keeps its spacing, so aligned columns stay aligned.
    if (textWidth(para, font, size) <= width) { lines.push(para.trimEnd()); continue; }
    const indent = font === "mono" ? (para.match(/^ */)?.[0] ?? "") : "";
    let line = "";
    for (const word of para.trim().split(/\s+/)) {
      const candidate = line ? `${line} ${word}` : indent + word;
      if (textWidth(candidate, font, size) <= width) { line = candidate; continue; }
      if (line) lines.push(line);
      let rest = word;
      while (textWidth(rest, font, size) > width) {
        let n = rest.length - 1;
        while (n > 1 && textWidth(rest.slice(0, n), font, size) > width) n--;
        lines.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      line = rest;
    }
    lines.push(line);
  }
  return lines;
}

type Image = { width: number; height: number; dict: string; data: Buffer; smask?: Buffer };

/** Decode a JPEG or 8-bit PNG into something a PDF can embed. Returns null for other formats. */
export function loadImage(bytes: Uint8Array): Image | null {
  const buf = Buffer.from(bytes);
  if (buf[0] === 0xff && buf[1] === 0xd8) return loadJpeg(buf);
  if (buf.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) return loadPng(buf);
  return null;
}

function loadJpeg(buf: Buffer): Image | null {
  let i = 2;
  while (i + 9 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    const marker = buf[i + 1];
    const len = buf.readUInt16BE(i + 2);
    // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      const height = buf.readUInt16BE(i + 5), width = buf.readUInt16BE(i + 7), comps = buf[i + 9];
      const cs = comps === 1 ? "/DeviceGray" : comps === 4 ? "/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]" : "/DeviceRGB";
      return { width, height, dict: `/ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode`, data: buf };
    }
    i += 2 + len;
  }
  return null;
}

function loadPng(buf: Buffer): Image | null {
  let pos = 8, width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  let palette: Buffer | null = null, trns: Buffer | null = null;
  const idat: Buffer[] = [];
  while (pos + 8 <= buf.length) {
    const len = buf.readUInt32BE(pos), kind = buf.toString("latin1", pos + 4, pos + 8), body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === "IHDR") { width = body.readUInt32BE(0); height = body.readUInt32BE(4); depth = body[8]; type = body[9]; interlace = body[12]; }
    else if (kind === "PLTE") palette = body;
    else if (kind === "tRNS") trns = body;
    else if (kind === "IDAT") idat.push(body);
    else if (kind === "IEND") break;
    pos += 12 + len;
  }
  if (depth !== 8 || interlace !== 0 || ![0, 2, 3, 4, 6].includes(type)) return null;

  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[type]!;
  const stride = width * channels;
  const raw = inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(stride * height);
  // Undo the per-row PNG filters.
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? px[dst + x - channels] : 0;
      const b = y > 0 ? px[dst + x - stride] : 0;
      const c = x >= channels && y > 0 ? px[dst + x - stride - channels] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[dst + x] = v & 255;
    }
  }

  const gray = type === 0 || type === 4;
  const color = Buffer.alloc(width * height * (gray ? 1 : 3));
  const alpha = type === 4 || type === 6 || (type === 3 && trns) ? Buffer.alloc(width * height, 255) : null;
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    if (type === 3) {
      const idx = px[s];
      palette?.copy(color, i * 3, idx * 3, idx * 3 + 3);
      if (alpha && trns && idx < trns.length) alpha[i] = trns[idx];
    } else if (gray) {
      color[i] = px[s];
      if (alpha) alpha[i] = px[s + 1];
    } else {
      color[i * 3] = px[s]; color[i * 3 + 1] = px[s + 1]; color[i * 3 + 2] = px[s + 2];
      if (alpha) alpha[i] = px[s + 3];
    }
  }
  return {
    width, height,
    dict: `/ColorSpace /Device${gray ? "Gray" : "RGB"} /BitsPerComponent 8 /Filter /FlateDecode`,
    data: deflateSync(color),
    smask: alpha && alpha.some(v => v !== 255) ? deflateSync(alpha) : undefined,
  };
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const rgb = ([r, g, b]: RGB) => `${num(r / 255)} ${num(g / 255)} ${num(b / 255)}`;
const hex = (text: string) => `<${Buffer.from(winAnsi(text)).toString("hex")}>`;

/** Builds a PDF page by page. Coordinates are in points from the top-left corner. */
export class PdfDocument {
  readonly width = 595.28;
  readonly height = 841.89;
  private pages: string[][] = [];
  private images: Image[] = [];
  private pageImages: Set<number>[] = [];

  constructor(private info: { title: string; author?: string }) {
    this.addPage();
  }

  get pageCount() { return this.pages.length; }
  private get ops() { return this.pages[this.pages.length - 1]; }

  addPage() {
    this.pages.push([]);
    this.pageImages.push(new Set());
  }

  /** Run drawing calls against an earlier page, e.g. to add footers once the page count is known. */
  onPage(index: number, draw: () => void) {
    const pages = this.pages, imgs = this.pageImages;
    this.pages = [pages[index]]; this.pageImages = [imgs[index]];
    try { draw(); } finally { this.pages = pages; this.pageImages = imgs; }
  }

  /** Draw one line of text with its baseline at y. */
  text(text: string, x: number, y: number, opts: { font?: FontName; size?: number; color?: RGB } = {}) {
    const { font = "regular", size = 10, color = [30, 30, 40] } = opts;
    this.ops.push(`BT /${FONT_RESOURCE[font].id} ${num(size)} Tf ${rgb(color)} rg ${num(x)} ${num(this.height - y)} Td ${hex(text)} Tj ET`);
  }

  line(x1: number, y1: number, x2: number, y2: number, color: RGB = [225, 223, 232], width = 0.75) {
    this.ops.push(`${rgb(color)} RG ${num(width)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`);
  }

  rect(x: number, y: number, w: number, h: number, fill: RGB) {
    this.ops.push(`${rgb(fill)} rg ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  /** Draw an image loaded with loadImage, top-left at (x, y). */
  image(img: Image, x: number, y: number, w: number, h: number) {
    let id = this.images.indexOf(img);
    if (id < 0) id = this.images.push(img) - 1;
    this.pageImages[this.pageImages.length - 1].add(id);
    this.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.height - y - h)} cm /Im${id} Do Q`);
  }

  toBuffer(): Buffer {
    const objects: (Buffer | string)[] = [];
    const add = (o: Buffer | string) => objects.push(o);
    const stream = (dict: string, data: Buffer) => Buffer.concat([Buffer.from(`<< ${dict} /Length ${data.length} >>\nstream\n`, "latin1"), data, Buffer.from("\nendstream", "latin1")]);
    const pdfString = (s: string) => `(${Buffer.from(winAnsi(s)).toString("latin1").replace(/[\\()]/g, m => `\\${m}`)})`;

    // 1 catalog, 2 pages, 3 info, 4–6 fonts, then images, then page + content pairs.
    const fontStart = 4, imageStart = fontStart + 3;
    const imageIds: number[] = [];
    let next = imageStart;
    for (const img of this.images) { imageIds.push(next); next += img.smask ? 2 : 1; }
    const pageStart = next;

    add("<< /Type /Catalog /Pages 2 0 R >>");
    add(`<< /Type /Pages /Count ${this.pages.length} /Kids [${this.pages.map((_, i) => `${pageStart + i * 2} 0 R`).join(" ")}] >>`);
    add(`<< /Title ${pdfString(this.info.title)} /Producer (Folio) ${this.info.author ? `/Author ${pdfString(this.info.author)}` : ""} >>`);
    for (const f of Object.values(FONT_RESOURCE)) add(`<< /Type /Font /Subtype /Type1 /BaseFont /${f.base} /Encoding /WinAnsiEncoding >>`);
    this.images.forEach((img, i) => {
      const smask = img.smask ? ` /SMask ${imageIds[i] + 1} 0 R` : "";
      add(stream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} ${img.dict}${smask}`, img.data));
      if (img.smask) add(stream(`/Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode`, img.smask));
    });
    const fonts = Object.values(FONT_RESOURCE).map((f, i) => `/${f.id} ${fontStart + i} 0 R`).join(" ");
    this.pages.forEach((ops, i) => {
      const xobjects = [...this.pageImages[i]].map(id => `/Im${id} ${imageIds[id]} 0 R`).join(" ");
      add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(this.width)} ${num(this.height)}] /Resources << /Font << ${fonts} >>${xobjects ? ` /XObject << ${xobjects} >>` : ""} >> /Contents ${pageStart + i * 2 + 1} 0 R >>`);
      add(stream("/Filter /FlateDecode", deflateSync(Buffer.from(ops.join("\n"), "latin1"))));
    });

    const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n", "latin1")];
    let offset = chunks[0].length;
    const offsets: number[] = [];
    objects.forEach((o, i) => {
      const body = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`, "latin1"), typeof o === "string" ? Buffer.from(o, "latin1") : o, Buffer.from("\nendobj\n", "latin1")]);
      offsets.push(offset);
      offset += body.length;
      chunks.push(body);
    });
    const xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map(o => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
    chunks.push(Buffer.from(`${xref}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${offset}\n%%EOF\n`, "latin1"));
    return Buffer.concat(chunks);
  }
}
