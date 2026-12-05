"use client";

import type { PageName } from "./Sidebar";
import ActivityChart from "./ActivityChart";
import CaptureCard from "./CaptureCard";
import MetricCards from "./MetricCards";
import RecentDocuments from "./RecentDocuments";
import type { ActivityPoint, DashboardDocument, DashboardMetrics } from "@/lib/dashboard-store";

type OverviewProps = {
  notify: (message: string) => void;
  onNavigate: (page: PageName) => void;
  metrics: DashboardMetrics | null;
  documents: DashboardDocument[];
  activity: ActivityPoint[];
  loading: boolean;
  onScanned: () => void;
};

export default function Overview({ notify, onNavigate, metrics, documents, activity, loading, onScanned }: OverviewProps) {
  return (
    <div className="page-content">
      <div className="welcome-row">
        <div><div className="eyebrow">DOCUMENT SCANNER</div><h1>Dashboard overview</h1><p className="subtitle">Your scanning activity and recent documents.</p></div>
        <button className="primary-button" onClick={() => onNavigate("Live capture")}><span>＋</span> New scan</button>
      </div>
      <MetricCards metrics={metrics}/>
      <div className="content-grid">
        <ActivityChart activity={activity} loading={loading}/>
        <RecentDocuments documents={documents} loading={loading} onViewAll={() => onNavigate("Documents")} notify={notify}/>
      </div>
      <CaptureCard notify={notify} onScanned={onScanned}/>
      <footer className="footer"><span>Folio document scanner</span><a href="#overview">Privacy · Support</a></footer>
    </div>
  );
}
