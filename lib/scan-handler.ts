import "server-only";

import { deleteScan, uploadScan } from "@/lib/cloudinary";
import { extractDocumentText } from "@/lib/gemini";

const MAX_BYTES = 15 * 1024 * 1024;

/** Validate, store, and extract text from a document upload. */
export async function handleScanUpload(request: Request): Promise<Response> {
  const form = await request.formData().catch(() => null);
  const file = form?.get("image");

  if (!(file instanceof File)) {
    return Response.json({ error: "Send an image in the 'image' form field." }, { status: 400 });
  }
  if (!file.type.startsWith("image/") && file.type !== "application/pdf") {
    return Response.json({ error: `Unsupported file type: ${file.type}` }, { status: 415 });
  }
  if (file.size > MAX_BYTES) {
    return Response.json({ error: "File is larger than 15 MB." }, { status: 413 });
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const [stored, extracted] = await Promise.allSettled([
    uploadScan(bytes),
    extractDocumentText(bytes, file.type),
  ]);

  if (extracted.status === "rejected") {
    console.error("[scan] Gemini request failed:", extracted.reason);
    if (stored.status === "fulfilled") {
      await deleteScan(stored.value.publicId).catch((error) => console.error("[scan] cleanup failed:", error));
    }
    return Response.json({ error: "Text extraction failed. Check the server AI configuration and try again." }, { status: 502 });
  }

  if (stored.status === "rejected") {
    console.error("[scan] Cloudinary upload failed:", stored.reason);
    return Response.json({ text: extracted.value, image: null, warning: "Image could not be stored." });
  }

  return Response.json({ text: extracted.value, image: stored.value });
}
