"use client";

import { useEffect, useState } from "react";
import { Icon } from "./icon";

/** Copies text, falling back to a hidden textarea where the Clipboard API is missing (plain http on a LAN address). */
async function copyText(text: string) {
  if (navigator.clipboard && window.isSecureContext) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  const ok = document.execCommand("copy");
  ta.remove();
  if (!ok) throw new Error("Copy failed");
}

/** A dark code block with a copy-to-clipboard button in its top-right corner. */
export function CopyCode({ code, className = "" }: { code: string; className?: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");

  useEffect(() => {
    if (state === "idle") return;
    const t = window.setTimeout(() => setState("idle"), 1600);
    return () => window.clearTimeout(t);
  }, [state]);

  return (
    <div className="copy-code">
      <code className={`lc-code ${className}`}>{code}</code>
      <button
        type="button"
        className={`copy-code-button ${state}`}
        aria-label={state === "copied" ? "Copied" : "Copy to clipboard"}
        title={state === "copied" ? "Copied" : state === "failed" ? "Copy failed" : "Copy to clipboard"}
        onClick={e => {
          e.stopPropagation(); // don't trigger a surrounding drop zone or link
          copyText(code).then(() => setState("copied"), () => setState("failed"));
        }}
      >
        <Icon name={state === "copied" ? "check" : state === "failed" ? "alert" : "copy"} size={13} />
      </button>
    </div>
  );
}
