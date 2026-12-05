"use client";

import { useRef, useState, type ChangeEvent } from "react";
import Icon from "./Icon";

type CaptureCardProps = { notify: (message: string) => void; onScanned: () => void };

export default function CaptureCard({ notify, onScanned }: CaptureCardProps) {
  const [capturing, setCapturing] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  async function startCapture(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setCapturing(true);
    notify("Uploading and processing your document…");

    const form = new FormData();
    form.set("image", file);
    form.set("title", file.name.replace(/\.[^.]+$/, ""));

    try {
      const response = await fetch("/api/v1", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The document could not be scanned.");
      onScanned();
      notify(result.warning ? `Saved with warning: ${result.warning}` : `Scan complete: ${result.document.title}`);
    } catch (error) {
      notify(error instanceof Error ? error.message : "The document could not be scanned.");
    } finally {
      setCapturing(false);
    }
  }

  return (
    <section className="capture-card">
      <div className="capture-copy"><span className="capture-kicker"><i/> DOCUMENT UPLOAD</span><h2>Ready for your next scan?</h2><p>Choose a document image or PDF to upload and extract its text.</p><button className="capture-button" onClick={() => fileInput.current?.click()} disabled={capturing}><Icon name="camera" size={16}/>{capturing ? "Processing…" : "Choose document"}<Icon name="arrow" size={14}/></button><input ref={fileInput} type="file" accept="image/*,application/pdf" capture="environment" onChange={startCapture} hidden/></div>
      <div className="capture-illustration" aria-hidden="true"><div className="scan-frame"><span className="paper"><i/><i/><i/><b/></span></div></div>
    </section>
  );
}
