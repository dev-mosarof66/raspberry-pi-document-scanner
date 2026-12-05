import { deleteScan, uploadScan } from "@/lib/cloudinary";
import { extractDocumentText } from "@/lib/gemini";

const MAX_BYTES = 15 * 1024 * 1024;

/** POST multipart/form-data with an `image` field → { text, image } */
export async function POST(request: Request) {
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

  // Store the image and extract text in parallel.
  const [stored, extracted] = await Promise.allSettled([
    uploadScan(bytes),
    extractDocumentText(bytes, file.type),
  ]);

  if (extracted.status === "rejected") {
    console.error("[scan] Gemini request failed:", extracted.reason);
    // Don't keep an orphaned image when the scan itself failed.
    if (stored.status === "fulfilled") {
      await deleteScan(stored.value.publicId).catch((e) => console.error("[scan] cleanup failed:", e));
    }
    return Response.json({ error: "Text extraction failed." }, { status: 502 });
  }

  if (stored.status === "rejected") {
    console.error("[scan] Cloudinary upload failed:", stored.reason);
    return Response.json({ text: extracted.value, image: null, warning: "Image could not be stored." });
  }

  return Response.json({ text: extracted.value, image: stored.value });
}
