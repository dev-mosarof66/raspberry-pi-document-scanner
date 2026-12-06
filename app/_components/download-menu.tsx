"use client";

import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

const FORMATS = [
  { id: "pdf", label: "PDF document", hint: "Fields, transcript and the original scan" },
  { id: "json", label: "JSON data", hint: "Structured fields for other systems" },
] as const;

/** Download button with a PDF / JSON choice. Files are generated on the server. */
export function DownloadMenu({ jobId }: { jobId: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  return (
    <div className="dl-menu" ref={ref}>
      <button type="button" className="filter-button" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(v => !v)}>
        <Icon name="download" size={14} /> Download <span className={`dl-caret ${open ? "up" : ""}`}><Icon name="chevron" size={12} /></span>
      </button>
      {open && (
        <div className="dl-pop" role="menu">
          {FORMATS.map(f => (
            <a key={f.id} role="menuitem" href={`/api/jobs/${encodeURIComponent(jobId)}/download?format=${f.id}`} download onClick={() => setOpen(false)}>
              <span className="dl-ext">{f.id.toUpperCase()}</span>
              <span><strong>{f.label}</strong><small>{f.hint}</small></span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
