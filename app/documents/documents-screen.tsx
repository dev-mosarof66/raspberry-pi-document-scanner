"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DocumentListItem, DocumentPage } from "@/lib/job-store";
import type { JobStatus } from "@/lib/scan-jobs";
import { useJobs, useNotify } from "../_components/app-shell";
import { ConfirmDialog } from "../_components/confirm-dialog";
import { Icon } from "../_components/icon";
import { DocThumb, StatusPill, scannedLabel, useNow } from "../_components/job-ui";

const PAGE_SIZE = 10;
const STATUS_OPTIONS: { value: JobStatus; label: string }[] = [
  { value: "completed", label: "Completed" },
  { value: "processing", label: "Processing" },
  { value: "failed", label: "Failed" },
];

type Filters = { status: string; type: string };

/** Filter icon button with a menu of statuses and document types. Closes on outside click or Escape. */
function FilterMenu({ types, counts, value, onChange }: {
  types: string[];
  counts: Record<JobStatus, number> | undefined;
  value: Filters;
  onChange: (next: Filters) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const activeCount = (value.status ? 1 : 0) + (value.type ? 1 : 0);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  const option = (key: keyof Filters, v: string, label: string, count?: number) => (
    <button key={`${key}-${v || "all"}`} role="menuitemradio" aria-checked={value[key] === v} className={value[key] === v ? "selected" : ""} onClick={() => onChange({ ...value, [key]: v })}>
      <span>{label}</span>
      {value[key] === v ? <Icon name="check" size={13} /> : count !== undefined ? <small>{count}</small> : null}
    </button>
  );

  return (
    <div className="filter-menu" ref={root}>
      <button
        className={`filter-trigger ${open || activeCount ? "active" : ""}`}
        aria-label={activeCount ? `Filters (${activeCount} active)` : "Filter documents"}
        title="Filter documents"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <Icon name="sliders" size={15} />
        {activeCount > 0 && <i className="filter-dot" />}
      </button>
      {open && (
        <div className="filter-pop" role="menu">
          <p className="filter-pop-label">Status</p>
          {option("status", "", "All statuses")}
          {STATUS_OPTIONS.map(s => option("status", s.value, s.label, counts?.[s.value]))}
          <div className="filter-pop-divider" />
          <p className="filter-pop-label">Document type</p>
          {option("type", "", "All types")}
          {types.map(t => option("type", t, t))}
          {types.length === 0 && <p className="filter-pop-empty">No types yet</p>}
          {activeCount > 0 && <button className="filter-pop-clear" onClick={() => { onChange({ status: "", type: "" }); setOpen(false); }}>Clear filters</button>}
        </div>
      )}
    </div>
  );
}

/** Retry (failed scans) and delete. Delete asks for confirmation in a dialog owned by the screen. */
function RowActions({ item, onRetry, onDelete }: { item: DocumentListItem; onRetry: () => Promise<void>; onDelete: () => void }) {
  const [busy, setBusy] = useState(false);
  const stop = (e: React.MouseEvent) => e.stopPropagation();

  const processing = item.status === "processing";
  return (
    <span className="row-actions" onClick={stop}>
      {item.status === "failed" && (
        <button className="row-action" disabled={busy || !item.canRetry} aria-label={`Retry ${item.id}`} title={item.canRetry ? "Retry" : "The image wasn't stored, so this scan can't be retried"} onClick={async e => { e.stopPropagation(); setBusy(true); await onRetry(); setBusy(false); }}>
          <Icon name="retry" size={14} />
        </button>
      )}
      <button className="row-action row-action-danger" disabled={busy || processing} aria-label={`Delete ${item.id}`} title={processing ? "Wait until processing finishes to delete" : "Delete"} onClick={e => { e.stopPropagation(); onDelete(); }}>
        <Icon name="trash" size={14} />
      </button>
      <span className="row-action" aria-hidden><Icon name="chevron" size={17} /></span>
    </span>
  );
}

export function DocumentsScreen() {
  const router = useRouter();
  const notify = useNotify();
  const { jobs } = useJobs();
  const now = useNow();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filters, setFilters] = useState<Filters>({ status: "", type: "" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DocumentPage | null>(null);
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  const [pendingDelete, setPendingDelete] = useState<DocumentListItem | null>(null);
  const [deleting, setDeleting] = useState(false);
  const cancelDelete = useCallback(() => setPendingDelete(null), []);

  // Refetch whenever a scan arrives, changes status or is removed, so the list stays current without polling.
  const jobsKey = jobs.map(j => `${j.id}:${j.status}`).join("|");
  const documentCount = jobs.filter(j => j.document).length;

  useEffect(() => {
    const t = window.setTimeout(() => { setDebouncedQuery(query.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (filters.type) params.set("type", filters.type);
    if (filters.status) params.set("status", filters.status);
    fetch(`/api/documents?${params}`, { signal: controller.signal })
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((d: DocumentPage) => { setData(d); setError(""); })
      .catch(err => { if (err.name !== "AbortError") setError("Couldn't load documents."); });
    return () => controller.abort();
  }, [page, debouncedQuery, filters, jobsKey, reload]);

  const setFilter = (next: Filters) => { setFilters(next); setPage(1); };

  async function retry(item: DocumentListItem) {
    try {
      const res = await fetch(`/api/jobs/${item.id}/retry`, { method: "POST" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      notify(`Retrying ${item.id}`);
    } catch (err) {
      notify(`Retry failed: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    const item = pendingDelete;
    setDeleting(true);
    try {
      const res = await fetch(`/api/jobs/${item.id}`, { method: "DELETE" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);
      notify(body.warning ?? `${item.title} deleted`);
      setReload(r => r + 1);
    } catch (err) {
      notify(`Delete failed: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  }

  const filtered = !!(debouncedQuery || filters.type || filters.status);
  const loading = data === null && !error;
  const empty = data !== null && data.total === 0 && !filtered;
  const first = data ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? first + data.items.length - 1 : 0;
  const statusLabel = STATUS_OPTIONS.find(s => s.value === filters.status)?.label;

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {documentCount} EXTRACTED</div>
          <h1>Documents</h1>
          <p className="subtitle">Every scan and the document extracted from it. Open one to see its fields, text and original image.</p>
        </div>
        <Link className="primary-button" href="/live-capture"><Icon name="plus" size={17} /> New scan</Link>
      </div>

      {empty ? (
        <section className="panel lc-empty">
          <div className="lc-frame"><Icon name="files" size={30} /></div>
          <h2>No documents yet</h2>
          <p>Scans appear here as soon as a device sends one.</p>
          <Link className="primary-button" href="/live-capture"><Icon name="scan" size={16} /> Go to Live capture</Link>
        </section>
      ) : (
        <section className="panel screen-panel">
          <div className="panel-heading">
            <div><h2>Library <span className="count-pill">{data?.total ?? 0}</span></h2><p>Newest first · saved in the database</p></div>
          </div>
          <div className="screen-toolbar">
            <label className="screen-search"><Icon name="search" size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search titles, fields, devices…" aria-label="Search documents" /></label>
            {statusLabel && (
              <span className="filter-chip">
                Status: {statusLabel}
                <button aria-label="Clear status filter" onClick={() => setFilter({ ...filters, status: "" })}><Icon name="close" size={11} /></button>
              </span>
            )}
            {filters.type && (
              <span className="filter-chip">
                Type: {filters.type}
                <button aria-label="Clear type filter" onClick={() => setFilter({ ...filters, type: "" })}><Icon name="close" size={11} /></button>
              </span>
            )}
            <FilterMenu types={data?.types ?? []} counts={data?.statusCounts} value={filters} onChange={setFilter} />
          </div>
          <div className="document-table">
            <div className="table-head table-with-actions"><span>DOCUMENT</span><span>TYPE</span><span>SCANNED</span><span>DEVICE</span><span>STATUS</span><span /></div>
            {loading && <p className="lc-muted" style={{ padding: "18px 0" }}>Loading documents…</p>}
            {error && <p className="lc-muted lc-bad" style={{ padding: "18px 0" }}>{error}</p>}
            {data?.items.map((d, i) => {
              const href = `/documents/${d.id}`;
              const sub = d.status === "failed"
                ? d.error ?? "Processing failed"
                : d.status === "processing"
                  ? `${d.id} · processing…`
                  : `${d.id} · ${d.fieldCount} ${d.fieldCount === 1 ? "field" : "fields"}`;
              return (
                <div key={d.id} className="table-row table-with-actions table-row-link" onClick={() => router.push(href)}>
                  <div className="doc-name">
                    <DocThumb title={d.title} index={first - 1 + i} />
                    <span className="doc-title">
                      <Link href={href} onClick={e => e.stopPropagation()}><strong>{d.title}</strong></Link>
                      <small className={d.status === "failed" ? "doc-sub-bad" : ""} title={sub}>{sub}</small>
                    </span>
                  </div>
                  <span className="doc-type">{d.documentType || "—"}</span>
                  <span className="doc-time">{scannedLabel(d.createdAt, now)}</span>
                  <span className="doc-device">{d.deviceId}</span>
                  <span><StatusPill status={d.status} /></span>
                  <RowActions item={d} onRetry={() => retry(d)} onDelete={() => setPendingDelete(d)} />
                </div>
              );
            })}
            {data && data.total === 0 && <p className="lc-muted" style={{ padding: "18px 0" }}>No documents match your search or filters.</p>}
          </div>
          {data && data.total > 0 && (
            <nav className="pager" aria-label="Pagination">
              <span>Showing {first}–{last} of {data.total}</span>
              <div className="pager-buttons">
                <button className="filter-button" disabled={data.page <= 1} onClick={() => setPage(data.page - 1)}><Icon name="chevron" size={13} /> Previous</button>
                <span className="pager-count">Page {data.page} of {data.pageCount}</span>
                <button className="filter-button" disabled={data.page >= data.pageCount} onClick={() => setPage(data.page + 1)}>Next <Icon name="chevron" size={13} /></button>
              </div>
            </nav>
          )}
        </section>
      )}

      {pendingDelete && (
        <ConfirmDialog title="Delete this scan?" busy={deleting} onConfirm={() => void confirmDelete()} onCancel={cancelDelete}>
          <p><strong>{pendingDelete.title}</strong> ({pendingDelete.id}) will be permanently deleted{pendingDelete.imageUrl ? ", along with its original image stored in Cloudinary" : ""}.</p>
          <p>This can&apos;t be undone.</p>
        </ConfirmDialog>
      )}
    </>
  );
}
