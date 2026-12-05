"use client";

import { useCallback, useEffect, useState } from "react";
import Icon from "./Icon";
import Overview from "./Overview";
import Sidebar, { type PageName } from "./Sidebar";
import type { ActivityPoint, DashboardDocument, DashboardMetrics } from "@/lib/dashboard-store";

type DashboardResponse = { metrics: DashboardMetrics; documents: DashboardDocument[]; activity: ActivityPoint[] };

async function fetchDashboardData(): Promise<DashboardResponse> {
  const response = await fetch("/api/v1", { cache: "no-store" });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? "Could not load dashboard data.");
  return result as DashboardResponse;
}

export default function Dashboard() {
  const [activePage, setActivePage] = useState<PageName>("Overview");
  const [toast, setToast] = useState("");
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [dashboard, setDashboard] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(""), 2600);
  }, []);

  const loadDashboard = useCallback(async () => {
    try {
      setDashboard(await fetchDashboardData());
    } catch (error) {
      setDashboard(null);
      notify(error instanceof Error ? error.message : "Could not connect to the dashboard API.");
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    let active = true;
    fetchDashboardData().then((data) => {
      if (active) setDashboard(data);
    }).catch((error: unknown) => {
      if (active) notify(error instanceof Error ? error.message : "Could not connect to the dashboard API.");
    }).finally(() => {
      if (active) setLoading(false);
    });
    return () => { active = false; };
  }, [notify]);

  function navigate(page: PageName) {
    setActivePage(page);
    if (page === "Live capture") notify("Use the document upload below to scan a file");
    if (page === "Documents") notify("Document library selected");
  }

  return (
    <main className="app-shell">
      <Sidebar activePage={activePage} onNavigate={navigate} onSettings={() => notify("Settings are not connected yet")}/>
      <section className="main-area" id="overview">
        <header className="topbar">
          <div className="breadcrumb">Workspace <Icon name="chevron" size={14}/><strong>{activePage}</strong></div>
          <div className="top-actions">
            <button className="search-button" onClick={() => notify("Search documents and devices")} aria-label="Search"><Icon name="search"/><span>Search anything...</span><kbd>⌘ K</kbd></button>
            <div className="notification-wrap"><button className="icon-button" aria-label="Notifications" onClick={() => setNotificationsOpen(!notificationsOpen)}><Icon name="bell"/></button>{notificationsOpen && <div className="notification-pop"><strong>No notifications</strong><span>Device and scan alerts will appear here when connected.</span></div>}</div>
          </div>
        </header>
        <Overview notify={notify} onNavigate={navigate} metrics={dashboard?.metrics ?? null} documents={dashboard?.documents ?? []} activity={dashboard?.activity ?? []} loading={loading} onScanned={() => { void loadDashboard(); }}/>
      </section>
      {toast && <div className="toast"><span className="toast-check"><Icon name="check" size={14}/></span>{toast}<button aria-label="Dismiss" onClick={() => setToast("")}><Icon name="close" size={14}/></button></div>}
    </main>
  );
}
