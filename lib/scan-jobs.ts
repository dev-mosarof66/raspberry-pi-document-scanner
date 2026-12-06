// Shared types for scan jobs. Imported by both server code and the browser,
// so nothing here may touch secrets or Node-only APIs.

export const STAGES = [
  { key: "received", label: "Image received", hint: "Upload from the device reached the server" },
  { key: "stored", label: "Stored in Cloudinary", hint: "Original image saved for review" },
  { key: "ocr", label: "Text extraction", hint: "The selected engine transcribes the page" },
  { key: "generate", label: "Document generation", hint: "Text is structured using the selected schema" },
  { key: "validate", label: "Validation", hint: "Generated JSON is checked" },
  { key: "completed", label: "Completed", hint: "Document is ready" },
] as const;

export type StageKey = (typeof STAGES)[number]["key"];
export type StageStatus = "pending" | "running" | "done" | "failed";
export type JobStatus = "processing" | "completed" | "failed";

export type JobStage = {
  key: StageKey;
  status: StageStatus;
  startedAt?: number;
  endedAt?: number;
  detail?: string;
};

export type StoredImage = {
  publicId: string;
  url: string;
  width?: number;
  height?: number;
  format: string;
  bytes: number;
};

export type DocumentField = { label: string; value: string };

export type GeneratedDocument = {
  documentType: string;
  title: string;
  language: string;
  summary: string;
  fields: DocumentField[];
  /** Typed values keyed by field key, when a custom schema was used. */
  data?: Record<string, unknown>;
  /** Required schema fields the document did not contain. */
  missing?: string[];
};

export type ScanJob = {
  id: string;
  /** The tenant this scan belongs to. */
  workspaceId: string;
  deviceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  /** Gemini model used to structure the document. */
  model: string;
  /** Engine used for text extraction, e.g. "LlamaParse · cost_effective tier". */
  ocrEngine?: string;
  /** Extraction schema used for document generation. */
  schema?: { id: string; name: string };
  status: JobStatus;
  createdAt: number;
  updatedAt: number;
  finishedAt?: number;
  retryCount: number;
  stages: JobStage[];
  image: StoredImage | null;
  text?: string;
  document?: GeneratedDocument;
  error?: string;
  warning?: string;
  /** Automatic email of the finished document to every opted-in account. */
  delivery?: {
    status: "sending" | "sent" | "failed" | "skipped";
    to: string[];
    at: number;
    subject?: string;
    attachments?: string[];
    error?: string;
  };
};
