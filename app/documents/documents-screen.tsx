"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { DocumentPage } from "@/lib/job-store";
import { useJobs } from "../_components/app-shell";
import { Icon } from "../_components/icon";
import { ScanThumb, formatDateTime } from "../_components/job-ui";

const PAGE_SIZE = 10;

export function DocumentsScreen() {
  const { jobs } = useJobs();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [type, setType] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<DocumentPage | null>(null);
  const [error, setError] = useState("");

  // Refetch when a new document finishes, so the list stays current without polling.
  const documentCount = jobs.filter(j => j.document).length;

  useEffect(() => {
    const t = window.setTimeout(() => { setDebouncedQuery(query.trim()); setPage(1); }, 250);
    return () => window.clearTimeout(t);
  }, [query]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page), pageSize: String(PAGE_SIZE) });
    if (debouncedQuery) params.set("q", debouncedQuery);
    if (type) params.set("type", type);
    fetch(`/api/documents?${params}`, { signal: controller.signal })
      .then(res => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((d: DocumentPage) => { setData(d); setError(""); })
      .catch(err => { if (err.name !== "AbortError") setError("Couldn't load documents."); });
    return () => controller.abort();
  }, [page, debouncedQuery, type, documentCount]);

  const loading = data === null && !error;
  const empty = data !== null && data.total === 0 && !debouncedQuery && !type;
  const first = data ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? first + data.items.length - 1 : 0;

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> {documentCount} EXTRACTED</div>
          <h1>Documents</h1>
          <p className="subtitle">Every document extracted from your scans. Open one to see its fields, text and original image.</p>
        </div>
        <Link className="primary-button" href="/live-capture"><Icon name="plus" size={17} /> New scan</Link>
      </div>

      {empty ? (
        <section className="panel lc-empty">
          <div className="lc-frame"><Icon name="files" size={30} /></div>
          <h2>No documents yet</h2>
          <p>Documents appear here as soon as a scan finishes processing.</p>
          <Link className="primary-button" href="/live-capture"><Icon name="scan" size={16} /> Go to Live capture</Link>
        </section>
      ) : (
        <section className="panel screen-panel">
          <div className="panel-heading">
            <div><h2>Library <span className="count-pill">{data?.total ?? 0}</span></h2><p>Newest first · kept in memory on the server</p></div>
          </div>
          <div className="screen-toolbar">
            <label className="screen-search"><Icon name="search" size={14} /><input value={query} onChange={e => setQuery(e.target.value)} placeholder="Search titles, fields, devices…" aria-label="Search documents" /></label>
            <div className="screen-chips">
              {["", ...(data?.types ?? [])].map(t => <button key={t || "all"} className={t === type ? "active" : ""} onClick={() => { setType(t); setPage(1); }}>{t || "All"}</button>)}
            </div>
          </div>
          <div className="doc-list">
            <div className="doc-list-row doc-list-head"><span /><span>DOCUMENT</span><span>TYPE</span><span>FIELDS</span><span>DEVICE</span><span>SCANNED</span><span /></div>
            {loading && <p className="lc-muted">Loading documents…</p>}
            {error && <p className="lc-muted lc-bad">{error}</p>}
            {data?.items.map(d => (
              <Link key={d.id} href={`/documents/${d.id}`} className="doc-list-row">
                <ScanThumb key={d.imageUrl ?? d.id} url={d.imageUrl} fileName={d.fileName} />
                <span className="doc-list-main"><strong>{d.title}</strong><small>{d.summary || d.id}</small></span>
                <span><span className="lc-doc-type">{d.documentType}</span></span>
                <span className="lc-cell">{d.fieldCount}</span>
                <span className="lc-cell">{d.deviceId}</span>
                <span className="lc-cell">{formatDateTime(d.createdAt)}</span>
                <span className="row-action"><Icon name="chevron" size={16} /></span>
              </Link>
            ))}
            {data && data.total === 0 && <p className="lc-muted">No documents match your search.</p>}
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
    </>
  );
}
