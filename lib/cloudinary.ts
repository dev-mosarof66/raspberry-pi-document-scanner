import "server-only";
import { v2 as cloudinary, type UploadApiResponse } from "cloudinary";

const FOLDER = process.env.CLOUDINARY_FOLDER ?? "document-scanner";

let configured = false;

function ensureConfigured() {
  if (configured) return;
  const { CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET } = process.env;
  if (!CLOUDINARY_CLOUD_NAME || !CLOUDINARY_API_KEY || !CLOUDINARY_API_SECRET) {
    throw new Error(
      "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in .env.local.",
    );
  }
  cloudinary.config({
    cloud_name: CLOUDINARY_CLOUD_NAME,
    api_key: CLOUDINARY_API_KEY,
    api_secret: CLOUDINARY_API_SECRET,
    secure: true,
  });
  configured = true;
}

export type StoredScan = {
  publicId: string;
  url: string;
  width?: number;
  height?: number;
  format: string;
  bytes: number;
  createdAt: string;
};

/** Upload a scanned image (or PDF) to Cloudinary, in a folder per workspace, and return where it lives. */
export function uploadScan(file: Uint8Array, workspaceId: string): Promise<StoredScan> {
  ensureConfigured();
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      { folder: `${FOLDER}/${workspaceId}`, resource_type: "auto" },
      (err, res?: UploadApiResponse) => {
        if (err || !res) return reject(err ?? new Error("Empty Cloudinary response"));
        resolve({
          publicId: res.public_id,
          url: res.secure_url,
          width: res.width,
          height: res.height,
          format: res.format,
          bytes: res.bytes,
          createdAt: res.created_at,
        });
      },
    );
    stream.end(Buffer.from(file));
  });
}

/** Remove a stored scan, e.g. if processing fails or the user deletes it. */
export async function deleteScan(publicId: string, resourceType: "image" | "raw" = "image") {
  ensureConfigured();
  await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
}
