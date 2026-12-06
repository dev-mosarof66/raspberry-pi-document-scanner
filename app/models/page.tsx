import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { GEMINI_MODEL } from "@/lib/gemini";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { engineInfo, getOcrEngine } from "@/lib/ocr-engine";
import { ModelStats } from "./model-stats";

export const metadata: Metadata = { title: "AI models · Folio" };

async function ModelsContent() {
  await connection(); // read the configuration per request, not at build time
  const user = await currentUser();
  if (!user) redirect("/login");
  const engines = await engineInfo(user.workspaceId);
  return <ModelStats initialEngine={await getOcrEngine(user.workspaceId)} engines={engines} geminiModel={GEMINI_MODEL} geminiReady={engines.find(e => e.id === "gemini")!.available} />;
}

export default function ModelsPage() {
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> GEMINI · LLAMAPARSE</div>
          <h1>AI models</h1>
          <p className="subtitle">Choose the engine that reads each scan. Gemini then structures the text into a document.</p>
        </div>
      </div>
      <Suspense fallback={<section className="panel screen-panel"><p className="lc-muted">Loading model configuration…</p></section>}>
        <ModelsContent />
      </Suspense>
    </>
  );
}
