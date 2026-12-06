import { documentJson, documentPdf, exportFileName } from "@/lib/document-export";
import { ensureJobsLoaded, getJob } from "@/lib/job-store";
import { requireUser } from "@/lib/auth";

/** "attachment" header with an ASCII fallback name and the exact UTF-8 name. */
function disposition(name: string) {
  return `attachment; filename="${name.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

/** GET ?format=pdf|json → the scan's document as a file download. */
export async function GET(request: Request, ctx: RouteContext<"/api/jobs/[id]/download">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const { id } = await ctx.params;
  const job = getJob(id, user.workspaceId);
  if (!job) return Response.json({ error: "Job not found." }, { status: 404 });

  const format = new URL(request.url).searchParams.get("format") ?? "pdf";
  if (format === "json") {
    return new Response(JSON.stringify(documentJson(job), null, 2), {
      headers: { "Content-Type": "application/json; charset=utf-8", "Content-Disposition": disposition(exportFileName(job, "json")) },
    });
  }
  if (format !== "pdf") return Response.json({ error: 'format must be "pdf" or "json".' }, { status: 400 });
  if (!job.document) return Response.json({ error: "The document isn't ready yet." }, { status: 409 });

  const { pdf, renderer } = await documentPdf(job);
  return new Response(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": disposition(exportFileName(job, "pdf")), "Cache-Control": "no-store", "X-PDF-Renderer": renderer },
  });
}
