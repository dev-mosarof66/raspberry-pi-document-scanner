"use client";

import Icon from "./Icon";
import type { DashboardDocument } from "@/lib/dashboard-store";

type RecentDocumentsProps = { documents: DashboardDocument[]; loading: boolean; onViewAll: () => void; notify: (message: string) => void };

export default function RecentDocuments({ documents, loading, onViewAll, notify }: RecentDocumentsProps) {
  return (
    <section className="panel recent-panel">
      <div className="panel-heading"><div><h2>Recent documents</h2><p>Your latest scans and their status</p></div><button className="text-action" onClick={onViewAll}>View all <Icon name="arrow" size={14}/></button></div>
      <div className="recent-list">
        {documents.map((document) => (
          <button className="recent-row" key={document.id} onClick={() => notify(`${document.title} opened for review`)}>
            <span className={`doc-thumb ${document.color}`}>{document.initials}</span>
            <span className="recent-copy"><strong>{document.title}</strong><small>{document.id} · {document.time}</small></span>
            <span className={`status-pill ${document.status.toLowerCase().replace(" ", "-")}`}><i/>{document.status}</span>
          </button>
        ))}
        {!documents.length && <p className="empty-documents">{loading ? "Loading recent documents…" : "No documents have been scanned yet."}</p>}
      </div>
      <button className="all-documents" onClick={onViewAll}>Open document library <Icon name="arrow" size={14}/></button>
    </section>
  );
}
