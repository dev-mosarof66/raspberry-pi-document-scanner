"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AppNotification, NotificationKind, NotificationSnapshot } from "@/lib/notifications";
import { useNotify } from "./app-shell";
import { Icon, type IconName } from "./icon";
import { useNow } from "./job-ui";

const KIND: Record<NotificationKind, { icon: IconName; tone: string }> = {
  completed: { icon: "check", tone: "good" },
  failed: { icon: "alert", tone: "bad" },
  emailed: { icon: "arrow", tone: "info" },
};

function ago(ms: number) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}

function markRead(ids?: string[]) {
  void fetch("/api/notifications/read", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(ids ? { ids } : {}) }).catch(() => {});
}

/** Header bell: live notifications from /api/notifications/stream, unread badge, mark as read. */
export function NotificationBell() {
  const router = useRouter();
  const notify = useNotify();
  const now = useNow(false, 30_000);
  const [items, setItems] = useState<AppNotification[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const unread = items.filter(n => !n.read).length;

  useEffect(() => {
    const source = new EventSource("/api/notifications/stream");
    source.addEventListener("snapshot", e => {
      const data = JSON.parse(e.data) as NotificationSnapshot;
      setItems(data.items);
      setLoaded(true);
    });
    source.addEventListener("notification", e => {
      const n = JSON.parse(e.data) as AppNotification;
      setItems(list => (list.some(x => x.id === n.id) ? list : [n, ...list].slice(0, 100)));
      notify(`${n.title}: ${n.body}`);
    });
    source.addEventListener("read", e => {
      const ids = new Set((JSON.parse(e.data) as { ids: string[] }).ids);
      setItems(list => list.map(n => (ids.has(n.id) ? { ...n, read: true } : n)));
    });
    return () => source.close();
  }, [notify]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  function openItem(n: AppNotification) {
    if (!n.read) {
      setItems(list => list.map(x => (x.id === n.id ? { ...x, read: true } : x)));
      markRead([n.id]);
    }
    setOpen(false);
    router.push(`/documents/${encodeURIComponent(n.jobId)}`);
  }

  function readAll() {
    setItems(list => list.map(n => ({ ...n, read: true })));
    markRead();
  }

  return (
    <div className="notification-wrap" ref={ref}>
      <button className="icon-button notification-button" aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(v => !v)}>
        <Icon name="bell" />
        {unread > 0 && <span className="nb-badge">{unread > 9 ? "9+" : unread}</span>}
      </button>
      {open && (
        <div className="nb-pop" role="dialog" aria-label="Notifications">
          <div className="nb-head">
            <strong>Notifications</strong>
            {unread > 0 && <button type="button" onClick={readAll}>Mark all read</button>}
          </div>
          <div className="nb-list thin-scroll">
            {!loaded ? (
              <p className="nb-empty">Loading…</p>
            ) : items.length === 0 ? (
              <p className="nb-empty"><strong>You&apos;re all caught up</strong><span>Finished, failed and emailed scans will appear here.</span></p>
            ) : items.map(n => (
              <button key={n.id} type="button" className={`nb-item ${n.read ? "" : "unread"}`} onClick={() => openItem(n)}>
                <span className={`nb-icon ${KIND[n.kind].tone}`}><Icon name={KIND[n.kind].icon} size={13} /></span>
                <span className="nb-copy">
                  <strong>{n.title}</strong>
                  <span>{n.body}</span>
                  <small>{now ? ago(now - n.createdAt) : ""}</small>
                </span>
                {!n.read && <i className="nb-dot" aria-label="Unread" />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
