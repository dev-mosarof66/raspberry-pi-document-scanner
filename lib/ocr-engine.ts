import "server-only";
import { GEMINI_MODEL, extractDocumentText } from "./gemini";
import { LLAMAPARSE_TIER, extractWithLlamaParse } from "./llamaparse";
import { getWorkspaceSettings, updateWorkspaceSettings } from "./workspace";

export const OCR_ENGINES = ["gemini", "llamaparse"] as const;
export type OcrEngine = (typeof OCR_ENGINES)[number];

export function isOcrEngine(value: unknown): value is OcrEngine {
  return typeof value === "string" && (OCR_ENGINES as readonly string[]).includes(value);
}

// Each workspace picks its engine on the AI models screen; until it does, OCR_ENGINE from .env.local applies.
export async function getOcrEngine(workspaceId: string): Promise<OcrEngine> {
  const { ocrEngine } = await getWorkspaceSettings(workspaceId);
  if (isOcrEngine(ocrEngine)) return ocrEngine;
  const fromEnv = process.env.OCR_ENGINE;
  return isOcrEngine(fromEnv) ? fromEnv : "gemini";
}

export async function setOcrEngine(workspaceId: string, engine: OcrEngine) {
  await updateWorkspaceSettings(workspaceId, { ocrEngine: engine });
}

export type EngineInfo = { id: OcrEngine; name: string; model: string; available: boolean; missing?: string };

export function engineInfo(): EngineInfo[] {
  return [
    { id: "gemini", name: "Google Gemini", model: GEMINI_MODEL, available: Boolean(process.env.GEMINI_API_KEY), missing: "GEMINI_API_KEY" },
    { id: "llamaparse", name: "LlamaParse", model: `${LLAMAPARSE_TIER} tier`, available: Boolean(process.env.LLAMA_CLOUD_API_KEY), missing: "LLAMA_CLOUD_API_KEY" },
  ];
}

/** Short label stored on each job, e.g. "LlamaParse · cost_effective tier". */
export function engineLabel(engine: OcrEngine) {
  const info = engineInfo().find(e => e.id === engine)!;
  return `${info.name} · ${info.model}`;
}

/** Transcribe a page with the given engine. Both return Markdown. */
export function extractText(engine: OcrEngine, bytes: Uint8Array, mimeType: string, fileName: string): Promise<string> {
  return engine === "llamaparse" ? extractWithLlamaParse(bytes, mimeType, fileName) : extractDocumentText(bytes, mimeType);
}
