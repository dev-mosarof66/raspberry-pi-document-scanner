"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ScanJob } from "@/lib/scan-jobs";
import { Icon, type IconName } from "./icon";

/* ---------- live jobs (one SSE connection for the whole app) ---------- */

export type Connection = "connecting" | "live" | "reconnecting";
type JobsState = { jobs: ScanJob[]; connection: Connection; loaded: boolean };

const JobsContext = createContext<JobsState>({ jobs: [], connection: "connecting", loaded: false });

/** Newest-first scan jobs, kept up to date from /api/jobs/stream. `loaded` turns true after the first snapshot. */
export function useJobs() {
  return useContext(JobsContext);
}

function useJobStream(): JobsState {
  const [jobs, setJobs] = useState<ScanJob[]>([]);
  const [connection, setConnection] = useState<Connection>("connecting");
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const source = new EventSource("/api/jobs/stream");
    source.onopen = () => setConnection("live");
    source.onerror = () => setConnection("reconnecting");
    source.addEventListener("snapshot", e => { setJobs(JSON.parse(e.data).jobs); setLoaded(true); });
    source.addEventListener("job", e => {
      const job: ScanJob = JSON.parse(e.data);
      setJobs(prev => {
        const i = prev.findIndex(j => j.id === job.id);
        if (i === -1) return [job, ...prev];
        if (prev[i].updatedAt > job.updatedAt) return prev;
        const next = prev.slice();
        next[i] = job;
        return next;
      });
    });
    return () => source.close();
  }, []);

  return { jobs, connection, loaded };
}

/* ---------- toast ---------- */

const NotifyContext = createContext<(message: string) => void>(() => {});

export function useNotify() {
  return useContext(NotifyContext);
}

/* ---------- navigation ---------- */

type NavItem = { name: string; href: string; icon: IconName; badge?: (jobs: ScanJob[]) => number };

const nav: { label: string; items: NavItem[] }[] = [
  {
    label: "Workspace",
    items: [
      { name: "Overview", href: "/", icon: "grid" },
      { name: "Live capture", href: "/live-capture", icon: "scan", badge: jobs => jobs.filter(j => j.status === "processing").length },
      { name: "Documents", href: "/documents", icon: "files", badge: jobs => jobs.filter(j => j.document).length },
    ],
  },
  {
    label: "Manage",
    items: [
      { name: "Devices", href: "/devices", icon: "cpu" },
      { name: "AI models", href: "/models", icon: "spark" },
      { name: "Schemas", href: "/schemas", icon: "sliders" },
    ],
  },
];

const settingsItem: NavItem = { name: "Settings", href: "/settings", icon: "settings" };
const allItems = [...nav.flatMap(g => g.items), settingsItem];

function isActive(pathname: string | null, href: string) {
  if (pathname === null) return false;
  return href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`);
}

function NavLink({ item, pathname }: { item: NavItem; pathname: string | null }) {
  const { jobs } = useJobs();
  const count = item.badge?.(jobs) ?? 0;
  const active = isActive(pathname, item.href);
  return (
    <Link href={item.href} className={`nav-item ${active ? "active" : ""}`} aria-current={active ? "page" : undefined}>
      <Icon name={item.icon} /><span>{item.name}</span>{count > 0 && <span className="nav-badge">{count}</span>}
    </Link>
  );
}

function NavGroups({ pathname }: { pathname: string | null }) {
  return <>{nav.map(group => <div className="nav-group" key={group.label}><div className="nav-label">{group.label}</div>{group.items.map(item => <NavLink key={item.href} item={item} pathname={pathname} />)}</div>)}</>;
}

function Breadcrumb({ pathname }: { pathname: string | null }) {
  const current = allItems.find(i => isActive(pathname, i.href));
  return <div className="breadcrumb">Workspace {current && <><Icon name="chevron" size={14} /><strong>{current.name}</strong></>}</div>;
}

// The URL isn't known while prerendering dynamic routes (e.g. /documents/[id]), so only these
// small pieces read it, each behind Suspense with a fallback that renders without an active item.
function WithPathname({ render }: { render: (pathname: string | null) => ReactNode }) {
  return <>{render(usePathname())}</>;
}

function PathAware({ render }: { render: (pathname: string | null) => ReactNode }) {
  return <Suspense fallback={render(null)}><WithPathname render={render} /></Suspense>;
}

export function AppShell({ children }: { children: ReactNode }) {
  const jobsState = useJobStream();
  const [toast, setToast] = useState("");
  const [showNotifications, setShowNotifications] = useState(false);
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  return (
    <JobsContext.Provider value={jobsState}>
      <NotifyContext.Provider value={notify}>
        <main className="app-shell">
          <aside className="sidebar">
            <Link className="brand" href="/"><span className="brand-mark"><span /><span /><span /><span /></span><span className="brand-name">folio<span className="brand-dot">.</span></span></Link>
            <button className="workspace-switch"><span className="workspace-avatar">N</span><span className="workspace-copy"><strong>Northstar Labs</strong><small>Free workspace</small></span><span className="switch-arrows">⌃<br />⌄</span></button>
            <nav className="nav-groups"><PathAware render={p => <NavGroups pathname={p} />} /></nav>
            <div className="sidebar-bottom">
              <PathAware render={p => <NavLink item={settingsItem} pathname={p} />} />
              <div className="help-card"><div className="help-glow" /><span className="help-icon"><Icon name="spark" size={16} /></span><strong>Need a hand?</strong><p>Visit our help center for tips and guides.</p><button onClick={() => notify("Help center is coming soon")}>Visit help center <Icon name="arrow" size={14} /></button></div>
              <button className="profile"><span className="profile-avatar">AM</span><span className="profile-copy"><strong>Alex Morgan</strong><small>Administrator</small></span><Icon name="more" size={18} /></button>
            </div>
          </aside>
          <section className="main-area">
            <header className="topbar">
              <PathAware render={p => <Breadcrumb pathname={p} />} />
              <div className="top-actions">
                <button className="icon-button search-shortcut" aria-label="Search" onClick={() => notify("Search documents and devices")}><Icon name="search" /><span>Search anything...</span><kbd>⌘ K</kbd></button>
                <div className="notification-wrap"><button className="icon-button notification-button" aria-label="Notifications" onClick={() => setShowNotifications(!showNotifications)}><Icon name="bell" /><i /></button>{showNotifications && <div className="notification-pop"><strong>You&apos;re all caught up</strong><span>New activity will appear here.</span></div>}</div>
                <span className="top-divider" />
                <button className="top-avatar" aria-label="Account">AM</button>
              </div>
            </header>
            <div className="page-content">
              {children}
            </div>
          </section>
          {toast && <div className="toast"><span className="toast-check"><Icon name="check" size={14} /></span>{toast}<button aria-label="Dismiss" onClick={() => setToast("")}><Icon name="close" size={14} /></button></div>}
        </main>
      </NotifyContext.Provider>
    </JobsContext.Provider>
  );
}
