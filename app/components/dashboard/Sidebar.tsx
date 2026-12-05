"use client";

import Icon, { type IconName } from "./Icon";

export type PageName = "Overview" | "Live capture" | "Documents";
type SidebarProps = { activePage: PageName; onNavigate: (page: PageName) => void; onSettings: () => void };

const workspaceLinks: { label: PageName; icon: IconName }[] = [
  { label: "Overview", icon: "overview" },
  { label: "Live capture", icon: "capture" },
  { label: "Documents", icon: "documents" },
];

export default function Sidebar({ activePage, onNavigate, onSettings }: SidebarProps) {
  return (
    <aside className="sidebar">
      <a className="brand" href="#overview" aria-label="Folio home">
        <span className="brand-mark"><i/><i/><i/><i/></span><span className="brand-name">folio<span>.</span></span>
      </a>
      <button className="workspace-switch" type="button">
        <span className="workspace-avatar">D</span><span className="workspace-copy"><strong>Document workspace</strong><small>Workspace</small></span><span className="switch-arrows">⌃<br/>⌄</span>
      </button>
      <nav className="workspace-nav" aria-label="Workspace">
        <p className="nav-label">Workspace</p>
        {workspaceLinks.map(({ label, icon }) => (
          <button key={label} type="button" onClick={() => onNavigate(label)} className={`nav-item ${activePage === label ? "active" : ""}`}>
            <Icon name={icon}/><span>{label}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-bottom">
        <button type="button" className="nav-item settings-link" onClick={onSettings}><Icon name="settings"/><span>Settings</span></button>
      </div>
    </aside>
  );
}
