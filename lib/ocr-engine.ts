import "server-only";
import { GEMINI_MODEL, extractDocumentText } from "./gemini";
import { LLAMAPARSE_TIER, extractWithLlamaParse } from "./llamaparse";
import { KEY_PROVIDERS, type KeyProvider, keyStatuses, resolveKey } from "./api-keys";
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

export type EngineInfo = { id: OcrEngine; name: string; model: string; available: boolean; missing?: string; keySource: "workspace" | "server" | "none" };

/** The engines and whether this workspace has a key for each (its own or the server's). */
export async function engineInfo(workspaceId: string): Promise<EngineInfo[]> {
  const keys = await keyStatuses(workspaceId).catch(() => null);
  const source = (p: KeyProvider) => keys?.find(k => k.provider === p)?.source ?? (process.env[KEY_PROVIDERS[p].env] ? "server" : "none");
  const gemini = source("gemini");
  const llama = source("llamaparse");
  return [
    { id: "gemini", name: "Google Gemini", model: GEMINI_MODEL, available: gemini !== "none", missing: "a Gemini API key", keySource: gemini },
    { id: "llamaparse", name: "LlamaParse", model: `${LLAMAPARSE_TIER} tier`, available: llama !== "none", missing: "a LlamaParse API key", keySource: llama },
  ];
}

/** Short label stored on each job, e.g. "LlamaParse · cost_effective tier". */
export async function engineLabel(workspaceId: string, engine: OcrEngine) {
  const info = (await engineInfo(workspaceId)).find(e => e.id === engine)!;
  return `${info.name} · ${info.model}`;
}

/** Transcribe a page with the given engine, using the workspace's key. Both return Markdown. */
export async function extractText(engine: OcrEngine, bytes: Uint8Array, mimeType: string, fileName: string, workspaceId: string): Promise<string> {
  if (engine === "gemini") return extractDocumentText(bytes, mimeType, workspaceId);
  const key = await resolveKey(workspaceId, "llamaparse");
  if (!key) throw new Error("No LlamaParse API key. Add one in Settings → API keys, or set LLAMA_CLOUD_API_KEY in .env.local.");
  return extractWithLlamaParse(bytes, mimeType, fileName, key);
}
