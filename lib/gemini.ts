import "server-only";
import { GoogleGenAI } from "@google/genai";

export const GEMINI_MODEL = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";

let client: GoogleGenAI | undefined;

/** Lazily-created Gemini client. Server-only: the API key never reaches the browser. */
export function getGemini(): GoogleGenAI {
  if (!client) {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not set. Add it to .env.local (see .env.example).");
    }
    client = new GoogleGenAI({ apiKey });
  }
  return client;
}

const SCAN_PROMPT =
  "This is a photo of a scanned document. Transcribe all of its text exactly, " +
  "preserving reading order, headings, lists and tables (as Markdown). " +
  "Return only the transcription.";

/** Send a document image to Gemini and return its transcribed text. */
export async function extractDocumentText(
  image: Uint8Array,
  mimeType: string,
  prompt: string = SCAN_PROMPT,
): Promise<string> {
  const response = await getGemini().models.generateContent({
    model: GEMINI_MODEL,
    contents: [
      { inlineData: { mimeType, data: Buffer.from(image).toString("base64") } },
      { text: prompt },
    ],
  });
  return response.text ?? "";
}
