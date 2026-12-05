import { handleScanUpload } from "@/lib/scan-handler";
import { getDashboardMetrics, getWeeklyActivity, listRecentDocuments, recordFailedJob, saveDocument } from "@/lib/dashboard-store";

/** GET /api/v1 or /api/v1?resource=documents */
export async function GET(request: Request) {
  const resource = new URL(request.url).searchParams.get("resource");
  const documents = listRecentDocuments();

  if (resource === "documents") {
    return Response.json({ documents }, { headers: { "Cache-Control": "no-store" } });
  }

  return Response.json({
    metrics: getDashboardMetrics(),
    documents,
    activity: getWeeklyActivity(),
  }, { headers: { "Cache-Control": "no-store" } });
}

/** POST multipart/form-data with an `image` field to scan and save a document. */
export async function POST(request: Request) {
  const form = await request.clone().formData().catch(() => null);
  const file = form?.get("image");
  const title = form?.get("title");

  if (!(file instanceof File)) {
    return Response.json({ error: "Choose an image or PDF file to scan." }, { status: 400 });
  }

  const startedAt = performance.now();
  const scanResponse = await handleScanUpload(request);
  const scanResult = await scanResponse.json();
  if (!scanResponse.ok) {
    recordFailedJob();
    return Response.json(scanResult, { status: scanResponse.status });
  }

  const document = saveDocument({
    title: typeof title === "string" && title.trim() ? title : file.name.replace(/\.[^.]+$/, ""),
    imageUrl: scanResult.image?.url,
    extractedText: scanResult.text ?? "",
    processingSeconds: (performance.now() - startedAt) / 1000,
  });

  return Response.json({ document, warning: scanResult.warning }, { status: 201 });
}
