// Shared types for scan jobs. Imported by both server code and the browser,
// so nothing here may touch secrets or Node-only APIs.

export const STAGES = [
  { key: "received", label: "Image received", hint: "Upload from the device reached the server" },
  { key: "stored", label: "Stored in Cloudinary", hint: "Original image saved for review" },
  { key: "ocr", label: "Text extraction", hint: "Gemini transcribes the page" },
  { key: "generate", label: "Document generation", hint: "Text is structured into a document" },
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
};

export type ScanJob = {
  id: string;
  deviceId: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  model: string;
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
  /** Most recent time the document was emailed to a client. */
  lastEmail?: { to: string[]; sentAt: number };
};
