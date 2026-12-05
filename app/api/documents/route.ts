import type { NextRequest } from "next/server";
import { listDocuments } from "@/lib/job-store";

const MAX_PAGE_SIZE = 50;

/**
 * GET /api/documents?page=1&pageSize=10&q=invoice&type=Receipt
 * → { items, total, page, pageSize, pageCount, types }
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const int = (key: string, fallback: number) => {
    const n = Number.parseInt(params.get(key) ?? "", 10);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return Response.json(
    listDocuments({
      page: int("page", 1),
      pageSize: Math.min(int("pageSize", 10), MAX_PAGE_SIZE),
      q: (params.get("q") ?? "").slice(0, 200),
      type: params.get("type") ?? "",
    }),
    { headers: { "Cache-Control": "no-store" } },
  );
}
