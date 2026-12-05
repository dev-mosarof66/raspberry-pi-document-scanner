import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ModelStats } from "./model-stats";

export const metadata: Metadata = { title: "AI models · Folio" };

async function ActiveModel() {
  await connection(); // read the configured model per request, not at build time
  const model = process.env.GEMINI_MODEL ?? "gemini-3.8-flash";
  const keySet = Boolean(process.env.GEMINI_API_KEY);
  return <ModelStats model={model} keySet={keySet} />;
}

export default function ModelsPage() {
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> GOOGLE GEMINI</div>
          <h1>AI models</h1>
          <p className="subtitle">The model that reads each scan and turns it into a structured document.</p>
        </div>
      </div>
      <Suspense fallback={<section className="panel screen-panel"><p className="lc-muted">Loading model configuration…</p></section>}>
        <ActiveModel />
      </Suspense>
    </>
  );
}
