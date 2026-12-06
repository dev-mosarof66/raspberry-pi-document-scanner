import "server-only";
import { GoogleGenAI } from "@google/genai";
import { resolveKey } from "./api-keys";
import { AUTO_SCHEMA_ID, type ExtractionSchema, toJsonSchema } from "./schemas";

export const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";

const clients = new Map<string, GoogleGenAI>();

/** Gemini client for a key. Server-only: keys never reach the browser. */
function clientFor(apiKey: string): GoogleGenAI {
  let c = clients.get(apiKey);
  if (!c) {
    if (clients.size > 50) clients.clear();
    c = new GoogleGenAI({ apiKey });
    clients.set(apiKey, c);
  }
  return c;
}

/** Gemini client for a workspace: its own key, else GEMINI_API_KEY from .env.local. */
export async function getGemini(workspaceId: string): Promise<GoogleGenAI> {
  const apiKey = await resolveKey(workspaceId, "gemini");
  if (!apiKey) throw new Error("No Gemini API key. Add one in Settings → API keys, or set GEMINI_API_KEY in .env.local.");
  return clientFor(apiKey);
}

/** Checks a key with one cheap request. Throws with Google's message when it's rejected. */
export async function checkGeminiKey(apiKey: string): Promise<void> {
  await new GoogleGenAI({ apiKey }).models.get({ model: GEMINI_MODEL });
}

const SCAN_PROMPT =
  "This is a photo of a scanned document. Transcribe all of its text exactly, " +
  "preserving reading order, headings, lists and tables (as Markdown). " +
  "Return only the transcription.";

/** Send a document image to Gemini and return its transcribed text. */
export async function extractDocumentText(
  image: Uint8Array,
  mimeType: string,
  workspaceId: string,
  prompt: string = SCAN_PROMPT,
): Promise<string> {
  const response = await (await getGemini(workspaceId)).models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      { inlineData: { mimeType, data: Buffer.from(image).toString("base64") } },
      { text: prompt },
    ],
  });
  return response.text ?? "";
}

export const DOCUMENT_SCHEMA = {
  type: "object",
  properties: {
    documentType: {
      type: "string",
      description: "Kind of document, e.g. Invoice, Receipt, Letter, ID card, Certificate, Form, Contract, Other",
    },
    title: { type: "string", description: "Short human-readable title for the document" },
    language: { type: "string", description: "Main language of the document, e.g. English" },
    summary: { type: "string", description: "One or two sentence summary of the document" },
    fields: {
      type: "array",
      description: "Key facts found in the document, in reading order",
      items: {
        type: "object",
        properties: {
          label: { type: "string", description: "Field name, e.g. Invoice number, Date, Total" },
          value: { type: "string", description: "Field value exactly as written" },
        },
        required: ["label", "value"],
      },
    },
  },
  required: ["documentType", "title", "language", "summary", "fields"],
};

/**
 * Turn transcribed text into a structured document. With Auto-detect the
 * model picks the document type and fields; with a custom schema it fills in
 * exactly that schema's fields. Returns the raw parsed JSON: validate it
 * before trusting it.
 */
export async function generateDocument(text: string, schema: ExtractionSchema, workspaceId: string): Promise<unknown> {
  const custom = schema.id !== AUTO_SCHEMA_ID;
  const instructions = custom
    ? `Below is the text of a scanned ${schema.name}${schema.description ? ` (${schema.description})` : ""}. ` +
      "Fill in every field of the response schema from it. Use only information present in the text; " +
      "when a field is not in the document, return null for it. Write dates as YYYY-MM-DD and numbers " +
      "without currency symbols or thousands separators."
    : "Below is the text of a scanned document. Identify what kind of document it is and " +
      "extract its key fields. Use only information present in the text.";
  const response = await (await getGemini(workspaceId)).models.generateContent({
    model: GEMINI_MODEL,
    contents: `${instructions}\n\n---\n${text}`,
    config: { responseMimeType: "application/json", responseJsonSchema: custom ? toJsonSchema(schema) : DOCUMENT_SCHEMA },
  });
  return JSON.parse(response.text ?? "");
}
