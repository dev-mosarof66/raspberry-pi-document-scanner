import type { NextRequest } from "next/server";
import { ensureJobsLoaded, listDocuments } from "@/lib/job-store";
import { requireUser } from "@/lib/auth";

const MAX_PAGE_SIZE = 50;

/**
 * GET /api/documents?page=1&pageSize=10&q=invoice&type=Receipt&status=failed
 * → { items, total, page, pageSize, pageCount, types, statusCounts }
 */
export async function GET(request: NextRequest) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await ensureJobsLoaded();
  const params = request.nextUrl.searchParams;
  const int = (key: string, fallback: number) => {
    const n = Number.parseInt(params.get(key) ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return Response.json(
    listDocuments({
      workspaceId: user.workspaceId,
      page: int("page", 1),
      pageSize: Math.min(int("pageSize", 10), MAX_PAGE_SIZE),
      q: (params.get("q") ?? "").slice(0, 200),
      type: params.get("type") ?? "",
      status: params.get("status") ?? "",
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
