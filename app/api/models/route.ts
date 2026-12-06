import { connection } from "next/server";
import { engineInfo, getOcrEngine, isOcrEngine, setOcrEngine } from "@/lib/ocr-engine";
import { requireUser } from "@/lib/auth";

/** GET → { ocrEngine, engines } */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  return Response.json({ ocrEngine: await getOcrEngine(user.workspaceId), engines: await engineInfo(user.workspaceId) });
}

/** POST { ocrEngine: "gemini" | "llamaparse" } → switches text extraction for new scans. */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const body = await request.json().catch(() => null);
  const engine = body?.ocrEngine;
  if (!isOcrEngine(engine)) {
    return Response.json({ error: 'ocrEngine must be "gemini" or "llamaparse".' }, { status: 400 });
  }
  const info = (await engineInfo(user.workspaceId)).find(e => e.id === engine)!;
  if (!info.available) {
    return Response.json({ error: `${info.name} isn't configured. Add ${info.missing} in Settings → API keys.` }, { status: 409 });
  }
  await setOcrEngine(user.workspaceId, engine);
  return Response.json({ ocrEngine: await getOcrEngine(user.workspaceId), engines: await engineInfo(user.workspaceId) });
}
