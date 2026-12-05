import "server-only";

export type DocumentStatus = "Needs review" | "Approved" | "Processing";

export type DashboardDocument = {
  title: string;
  id: string;
  type: string;
  time: string;
  status: DocumentStatus;
  initials: string;
  color: "lavender" | "peach" | "mint";
  createdAt: string;
  imageUrl?: string;
  extractedText?: string;
  processingSeconds?: number;
};

export type DashboardMetrics = {
  documentsScanned: number;
  processingRate: number | null;
  successfulJobs: number;
  failedJobs: number;
  averageProcessingSeconds: number | null;
  connectedDevices: number;
  totalDevices: number;
};

export type ActivityPoint = { day: string; count: number };

const documents: DashboardDocument[] = [];
let failedJobs = 0;

export function getDashboardMetrics(): DashboardMetrics {
  const successfulJobs = documents.filter((document) => document.status !== "Processing").length;
  const totalJobs = successfulJobs + failedJobs;
  const timedDocuments = documents.filter((document) => document.processingSeconds !== undefined);
  const averageProcessingSeconds = timedDocuments.length
    ? timedDocuments.reduce((sum, document) => sum + (document.processingSeconds ?? 0), 0) / timedDocuments.length
    : null;

  return {
    documentsScanned: documents.length,
    processingRate: totalJobs ? (successfulJobs / totalJobs) * 100 : null,
    successfulJobs,
    failedJobs,
    averageProcessingSeconds,
    connectedDevices: 0,
    totalDevices: 0,
  };
}

export function recordFailedJob() {
  failedJobs += 1;
}

export function getWeeklyActivity() {
  const today = new Date();
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (6 - index));
    return { date, count: 0 };
  });

  for (const document of documents) {
    const createdAt = new Date(document.createdAt);
    const day = days.find(({ date }) => date.toDateString() === createdAt.toDateString());
    if (day) day.count += 1;
  }

  return days.map(({ date, count }) => ({
    day: date.toLocaleDateString("en-US", { weekday: "short", day: "numeric" }),
    count,
  }));
}

export function listRecentDocuments() {
  return documents.slice(0, 5);
}

export function saveDocument(input: { title: string; imageUrl?: string; extractedText: string; processingSeconds: number }) {
  const title = input.title.trim() || "Scanned document";
  const initials = title.split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase();
  const createdAt = new Date().toISOString();
  const document: DashboardDocument = {
    title,
    id: `DOC-${new Date().getFullYear()}-${String(Date.now()).slice(-6)}`,
    type: "Document",
    time: new Date(createdAt).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }),
    status: "Needs review",
    initials: initials || "SC",
    color: "lavender",
    createdAt,
    imageUrl: input.imageUrl,
    extractedText: input.extractedText,
    processingSeconds: input.processingSeconds,
  };
  documents.unshift(document);
  return document;
}
