import "server-only";

// LlamaParse API v2 over plain HTTP (the @llamaindex/llama-cloud SDK wraps the same endpoints).
// Docs: https://developers.llamaindex.ai/llamaparse/parse/guides/api-reference/
const BASE_URL = process.env.LLAMA_CLOUD_BASE_URL ?? "https://api.cloud.llamaindex.ai";

/** fast | cost_effective | agentic | agentic_plus */
export const LLAMAPARSE_TIER = process.env.LLAMAPARSE_TIER ?? "cost_effective";

const POLL_MS = 2_000;
const TIMEOUT_MS = 180_000;

type JobStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED" | "CANCELLED";

type GetJobResponse = {
  job?: { id: string; status: JobStatus; error_message?: string | null };
  markdown_full?: string | null;
  markdown?: { pages?: { markdown?: string; success?: boolean }[] } | null;
};

function apiKey() {
  const key = process.env.LLAMA_CLOUD_API_KEY;
  if (!key) throw new Error("LLAMA_CLOUD_API_KEY is not set. Add it to .env.local (see .env.example).");
  return key;
}

async function errorMessage(res: Response) {
  const body = await res.text().catch(() => "");
  try {
    const json = JSON.parse(body);
    const detail = Array.isArray(json.detail) ? json.detail.map((d: { msg?: string }) => d.msg).join("; ") : json.detail ?? json.error;
    if (detail) return `LlamaParse HTTP ${res.status}: ${detail}`;
  } catch {}
  return `LlamaParse HTTP ${res.status}${body ? `: ${body.slice(0, 200)}` : ""}`;
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));

/** Upload a page to LlamaParse, wait for the parse job, and return its Markdown. */
export async function extractWithLlamaParse(bytes: Uint8Array, mimeType: string, fileName: string): Promise<string> {
  const headers = { Authorization: `Bearer ${apiKey()}` };

  const form = new FormData();
  form.append("file", new Blob([bytes.slice()], { type: mimeType }), fileName);
  form.append("configuration", JSON.stringify({ tier: LLAMAPARSE_TIER, version: "latest" }));

  const created = await fetch(`${BASE_URL}/api/v2/parse/upload`, { method: "POST", headers, body: form });
  if (!created.ok) throw new Error(await errorMessage(created));
  const createdJson = (await created.json()) as { id?: string; job?: { id?: string } };
  const jobId = createdJson.id ?? createdJson.job?.id;
  if (!jobId) throw new Error("LlamaParse did not return a job id");

  const deadline = Date.now() + TIMEOUT_MS;
  while (Date.now() < deadline) {
    await sleep(POLL_MS);
    const res = await fetch(`${BASE_URL}/api/v2/parse/${encodeURIComponent(jobId)}?expand=markdown_full,markdown`, { headers });
    if (!res.ok) throw new Error(await errorMessage(res));
    const data = (await res.json()) as GetJobResponse;
    const status = data.job?.status;

    if (status === "COMPLETED") {
      const markdown = data.markdown_full
        ?? data.markdown?.pages?.filter(p => p.success !== false).map(p => p.markdown ?? "").join("\n\n")
        ?? "";
      return markdown.trim();
    }
    if (status === "FAILED" || status === "CANCELLED") {
      throw new Error(`LlamaParse job ${status.toLowerCase()}${data.job?.error_message ? `: ${data.job.error_message}` : ""}`);
    }
  }
  throw new Error(`LlamaParse did not finish within ${TIMEOUT_MS / 1000}s (job ${jobId})`);
}
