import type { Metadata } from "next";
import { DocumentsScreen } from "./documents-screen";

export const metadata: Metadata = { title: "Documents · Folio" };

export default function DocumentsPage() {
  return <DocumentsScreen />;
}
