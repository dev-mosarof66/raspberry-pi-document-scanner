"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { Icon, type IconName } from "./icon";

/**
 * Modal confirmation, used in place of window.confirm. Escape or a backdrop
 * click cancels (unless busy). Focus starts on Cancel so Enter never confirms
 * a destructive action by accident.
 */
export function ConfirmDialog({ title, children, confirmLabel = "Delete", busyLabel = "Deleting…", icon = "trash", tone = "danger", busy = false, onConfirm, onCancel }: {
  title: string;
  children: ReactNode;
  confirmLabel?: string;
  busyLabel?: string;
  icon?: IconName;
  /** "danger" for deletes, "warning" for discarding unsaved work. */
  tone?: "danger" | "warning";
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  return (
    <div className="modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onCancel(); }}>
      <div className={`modal modal-${tone}`} role="alertdialog" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-body">
        <span className="modal-icon"><Icon name={icon} size={18} /></span>
        <h2 id="confirm-title">{title}</h2>
        <div id="confirm-body" className="modal-body">{children}</div>
        <div className="modal-actions">
          <button className="modal-button modal-confirm" disabled={busy} onClick={onConfirm}>{busy ? busyLabel : confirmLabel}</button>
          <button ref={cancelRef} className="modal-button modal-cancel" disabled={busy} onClick={onCancel}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
