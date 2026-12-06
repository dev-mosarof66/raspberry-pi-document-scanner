import type { Metadata } from "next";
import { LiveCapture } from "../_components/live-capture";

export const metadata: Metadata = { title: "Live capture · Folio" };

export default function LiveCapturePage() {
  return <LiveCapture />;
}
