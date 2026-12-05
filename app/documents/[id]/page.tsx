import type { Metadata } from "next";
import { Suspense } from "react";
import { DocumentDetail } from "./document-detail";

export const metadata: Metadata = { title: "Document · Folio" };

export default function DocumentPage() {
  // The id is only known at request time, so the detail view streams in behind Suspense.
  return (
    <Suspense fallback={<section className="panel lc-empty"><h2>Loading document…</h2></section>}>
      <DocumentDetail />
    </Suspense>
  );
}
