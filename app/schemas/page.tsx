import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { DOCUMENT_SCHEMA } from "@/lib/gemini";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/auth";
import { listSchemas } from "@/lib/schema-store";
import { SchemaEditor } from "./schema-editor";

export const metadata: Metadata = { title: "Schemas · Folio" };

async function SchemasContent() {
  await connection(); // schemas change at runtime
  const user = await currentUser();
  if (!user) redirect("/login");
  const { activeId, schemas } = await listSchemas(user.workspaceId);
  return <SchemaEditor initialSchemas={schemas} initialActiveId={activeId} autoJsonSchema={DOCUMENT_SCHEMA} />;
}

export default function SchemasPage() {
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> EXTRACTION SCHEMAS</div>
          <h1>Schemas</h1>
          <p className="subtitle">Define the fields to pull out of each document. Gemini fills them in and the server validates the result.</p>
        </div>
      </div>
      <Suspense fallback={<section className="panel screen-panel"><p className="lc-muted">Loading schemas…</p></section>}>
        <SchemasContent />
      </Suspense>
    </>
  );
}
