import "server-only";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

// Renders HTML to PDF with a headless Chrome/Chromium/Edge. A browser shapes
// every script correctly (Bengali conjuncts, Arabic joining, CJK) using the
// system fonts, which the standard PDF fonts can't do.

const CANDIDATES: Record<string, string[]> = {
  win32: [
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    `${process.env.LOCALAPPDATA ?? ""}\\Google\\Chrome\\Application\\chrome.exe`,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ],
  darwin: [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  ],
  linux: ["/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/snap/bin/chromium", "/usr/bin/microsoft-edge"],
};

// Loaded at runtime: the browser is an external program, so there's nothing for the bundler to trace.
const { execFile } = process.getBuiltinModule("node:child_process") as typeof import("node:child_process");

/** The browser used for PDFs: PDF_BROWSER if set, otherwise the first one installed. */
export function findBrowser(): string | null {
  const configured = process.env.PDF_BROWSER;
  if (configured) return existsSync(configured) ? configured : null;
  return (CANDIDATES[process.platform] ?? CANDIDATES.linux).find(p => existsSync(p)) ?? null;
}

/** Print an HTML document to PDF. Throws if no browser is installed or printing fails. */
export async function htmlToPdf(html: string, timeoutMs = 45_000): Promise<Buffer> {
  const browser = findBrowser();
  if (!browser) throw new Error("No Chrome, Chromium or Edge found. Install one or set PDF_BROWSER.");

  const dir = await mkdtemp(path.join(tmpdir(), "folio-pdf-"));
  const input = path.join(dir, "document.html");
  const output = path.join(dir, "document.pdf");
  try {
    await writeFile(input, html, "utf8");
    await new Promise<void>((resolve, reject) => {
      execFile(browser, [
        "--headless=new",
        "--disable-gpu",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-background-networking",
        "--hide-scrollbars",
        // A throwaway profile, so this never attaches to the user's own browser session.
        `--user-data-dir=${path.join(dir, "profile")}`,
        "--no-pdf-header-footer",
        `--print-to-pdf=${output}`,
        pathToFileURL(input).href,
      ], { timeout: timeoutMs, windowsHide: true }, err => (existsSync(output) ? resolve() : reject(err ?? new Error("The browser did not produce a PDF"))));
    });
    return await readFile(output);
  } finally {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  }
}
