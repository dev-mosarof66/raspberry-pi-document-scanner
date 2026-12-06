"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import type { ScanJob } from "@/lib/scan-jobs";
import type { Workspace } from "@/lib/workspace-options";
import { Icon, type IconName } from "./icon";
import { NotificationBell } from "./notification-bell";
import { ProfileMenu } from "./profile-menu";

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
    source.addEventListener("removed", e => {
      const { id } = JSON.parse(e.data) as { id: string };
      setJobs(prev => prev.filter(j => j.id !== id));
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
      { name: "Overview", href: "/dashboard", icon: "grid" },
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
  return pathname === href || pathname.startsWith(`${href}/`);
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

/* ---------- signed-in account ---------- */

export type CurrentUser = { id: string; email: string; name: string | null; deliver: boolean; extraRecipients: string[]; workspaceId: string; role: "owner" | "member" };
type UserState = {
  user: CurrentUser | null;
  workspace: Workspace | null;
  setUser: (u: CurrentUser) => void;
  setWorkspace: (w: Workspace) => void;
  signOut: () => Promise<void>;
};

const UserContext = createContext<UserState>({ user: null, workspace: null, setUser: () => {}, setWorkspace: () => {}, signOut: async () => {} });

/** The signed-in account (null while loading), with a setter for settings changes and sign-out. */
export function useUser() {
  return useContext(UserContext);
}

function goToLogin() {
  const next = window.location.pathname + window.location.search;
  window.location.replace(next === "/dashboard" ? "/login" : `/login?next=${encodeURIComponent(next)}`);
}

/** Loads the account and workspace; an invalid session goes to /login, unfinished setup to /onboarding. */
function useCurrentUser(): UserState {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  useEffect(() => {
    let active = true;
    fetch("/api/auth/me", { cache: "no-store" }).then(async res => {
      if (!active) return;
      if (res.status === 401) {
        await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
        goToLogin();
        return;
      }
      if (!res.ok) return;
      const data = (await res.json()) as { user: CurrentUser; workspace: Workspace | null; needsOnboarding: boolean };
      if (data.needsOnboarding) {
        window.location.replace("/onboarding");
        return;
      }
      setUser(data.user);
      setWorkspace(data.workspace);
    }).catch(() => {});
    return () => { active = false; };
  }, []);
  const signOut = useCallback(async () => {
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.replace("/login");
  }, []);
  return { user, workspace, setUser, setWorkspace, signOut };
}

/** "Mosarof Hossain" → "MH"; falls back to the email's first letters. */
const initialsOf = (user: CurrentUser | null) => {
  if (!user) return "";
  const fromName = user.name?.split(/\s+/).map(w => w.match(/[\p{L}\p{N}]/u)?.[0]).filter(Boolean).slice(0, 2).join("");
  return (fromName || user.email.split("@")[0].replace(/[^a-z0-9]/gi, "").slice(0, 2)).toUpperCase() || "?";
};

/**
 * The landing page (/), login and onboarding render on their own; every other page gets the dashboard shell.
 * Reading the URL needs Suspense (see PathAware), so the fallback is the dashboard.
 */
export function AppShell({ children }: { children: ReactNode }) {
  return <Suspense fallback={<DashboardShell>{children}</DashboardShell>}><ShellGate>{children}</ShellGate></Suspense>;
}

function ShellGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return pathname === "/" || pathname === "/login" || pathname === "/onboarding" ? <>{children}</> : <DashboardShell>{children}</DashboardShell>;
}

function DashboardShell({ children }: { children: ReactNode }) {
  const jobsState = useJobStream();
  const userState = useCurrentUser();
  const { user, workspace, signOut } = userState;
  const [toast, setToast] = useState("");
  const toastTimer = useRef<number | undefined>(undefined);

  const notify = useCallback((message: string) => {
    setToast(message);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(""), 2600);
  }, []);

  return (
    <UserContext.Provider value={userState}>
    <JobsContext.Provider value={jobsState}>
      <NotifyContext.Provider value={notify}>
        <main className="app-shell">
          <aside className="sidebar">
            <Link className="brand" href="/dashboard"><span className="brand-mark"><span /><span /><span /><span /></span><span className="brand-name">folio<span className="brand-dot">.</span></span></Link>
            <Link className="workspace-switch" href="/settings" title="Workspace settings"><span className="workspace-avatar">{workspace?.name.trim()[0]?.toUpperCase() ?? ""}</span><span className="workspace-copy"><strong>{workspace?.name ?? " "}</strong><small>{workspace?.businessType ?? " "}</small></span><Icon name="settings" size={14} /></Link>
            <nav className="nav-groups"><PathAware render={p => <NavGroups pathname={p} />} /></nav>
            <div className="sidebar-bottom">
              <PathAware render={p => <NavLink item={settingsItem} pathname={p} />} />
              <div className="help-card"><div className="help-glow" /><span className="help-icon"><Icon name="spark" size={16} /></span><strong>Need a hand?</strong><p>Visit our help center for tips and guides.</p><button onClick={() => notify("Help center is coming soon")}>Visit help center <Icon name="arrow" size={14} /></button></div>
              <div className="profile">
                <span className="profile-avatar">{initialsOf(user)}</span>
                <span className="profile-copy"><strong title={user?.email}>{user?.name ?? user?.email ?? "Loading…"}</strong><small title={user?.email}>{user ? user.email : " "}</small></span>
                <button className="profile-signout" aria-label="Sign out" title="Sign out" onClick={() => void signOut()}><Icon name="logout" size={16} /></button>
              </div>
            </div>
          </aside>
          <section className="main-area">
            <header className="topbar">
              <PathAware render={p => <Breadcrumb pathname={p} />} />
              <div className="top-actions">
                <NotificationBell />
                <span className="top-divider" />
                <ProfileMenu initials={initialsOf(user)} name={user?.name ?? null} email={user?.email ?? null} workspaceName={workspace?.name ?? null} role={user?.role ?? null} onSignOut={signOut} />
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
    </UserContext.Provider>
  );
}
