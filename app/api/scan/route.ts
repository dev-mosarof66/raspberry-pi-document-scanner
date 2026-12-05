import { handleScanUpload } from "@/lib/scan-handler";

/** POST multipart/form-data with an `image` field → extracted text and image metadata. */
export async function POST(request: Request) {
  return handleScanUpload(request);
}
