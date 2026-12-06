import type { Metadata } from "next";
import { connection } from "next/server";
import { Suspense } from "react";
import { ApiKeys } from "./api-keys";
import { EmailDelivery } from "./email-delivery";
import { TeamSettings } from "./team-settings";
import { WorkspaceSettings } from "./workspace-settings";

export const metadata: Metadata = { title: "Settings · Folio" };

type Check = { name: string; ok: boolean; detail: string };

/** Reports which integrations are configured. Shows only yes/no and non-secret values. */
async function Integrations() {
  await connection(); // read env per request, not at build time
  const env = process.env;
  const cloudinary = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET);

  const groups: { title: string; hint: string; checks: Check[] }[] = [
    {
      title: "Google Gemini",
      hint: "Text extraction and document generation",
      checks: [
        { name: "GEMINI_API_KEY (server)", ok: Boolean(env.GEMINI_API_KEY), detail: env.GEMINI_API_KEY ? "Set · used by workspaces without their own key" : "Not set · each workspace must add its own key" },
        { name: "GEMINI_MODEL", ok: true, detail: env.GEMINI_MODEL ?? "gemini-3.8-flash (default)" },
      ],
    },
    {
      title: "LlamaParse",
      hint: "Optional text extraction engine",
      checks: [
        { name: "LLAMA_CLOUD_API_KEY (server)", ok: Boolean(env.LLAMA_CLOUD_API_KEY), detail: env.LLAMA_CLOUD_API_KEY ? "Set · used by workspaces without their own key" : "Not set · workspaces can add their own key" },
        { name: "LLAMAPARSE_TIER", ok: true, detail: env.LLAMAPARSE_TIER ?? "cost_effective (default)" },
        { name: "OCR_ENGINE", ok: true, detail: env.OCR_ENGINE ?? "gemini (default)" },
      ],
    },
    {
      title: "Cloudinary",
      hint: "Stores the original scanned images",
      checks: [
        { name: "CLOUDINARY_CLOUD_NAME", ok: Boolean(env.CLOUDINARY_CLOUD_NAME), detail: env.CLOUDINARY_CLOUD_NAME ?? "Missing" },
        { name: "CLOUDINARY_API_KEY / SECRET", ok: Boolean(env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET), detail: env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET ? "Set" : "Missing" },
        { name: "CLOUDINARY_FOLDER", ok: true, detail: env.CLOUDINARY_FOLDER ?? "document-scanner (default)" },
      ],
    },
    {
      title: "Storage",
      hint: "Where scan jobs and documents are kept",
      checks: [
        { name: "Scans and documents", ok: Boolean(env.DATABASE_URL), detail: env.DATABASE_URL ? "Postgres (Neon) · table scan_jobs · kept across restarts" : "In memory only · cleared on restart · set DATABASE_URL to keep them" },
        { name: "Extraction schemas", ok: Boolean(env.DATABASE_URL), detail: env.DATABASE_URL ? "Postgres · per workspace · table extraction_schemas" : "Needs DATABASE_URL" },
        { name: "ENCRYPTION_KEY", ok: (env.ENCRYPTION_KEY?.length ?? 0) >= 16, detail: (env.ENCRYPTION_KEY?.length ?? 0) >= 16 ? "Set · workspace API keys are stored encrypted" : "Not set · workspaces can't save their own API keys" },
        { name: "DATABASE_URL", ok: Boolean(env.DATABASE_URL), detail: env.DATABASE_URL ? "Postgres connection set · workspaces, accounts, scans, schemas and device keys" : "Not set" },
      ],
    },
  ];

  return (
    <section className="settings-grid">
      {groups.map(g => (
        <div key={g.title} className="panel screen-panel">
          <div className="panel-heading"><div><h2>{g.title}</h2><p>{g.hint}</p></div>{g.title === "Cloudinary" && <span className={`status-pill ${cloudinary ? "approved" : "failed"}`}><i />{cloudinary ? "Connected" : "Not configured"}</span>}</div>
          <dl className="lc-fields settings-list">
            {g.checks.map(c => <div key={c.name}><dt><i className={`status-dot ${c.ok ? "" : "off"}`} /> {c.name}</dt><dd>{c.detail}</dd></div>)}
          </dl>
        </div>
      ))}
    </section>
  );
}

export default function SettingsPage() {
  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> WORKSPACE</div>
          <h1>Settings</h1>
          <p className="subtitle">Your workspace, team and email delivery, and integration status for this server. Integration values come from .env.local; secrets are never shown.</p>
        </div>
      </div>
      <div className="settings-account">
        <WorkspaceSettings />
        <EmailDelivery />
        <TeamSettings />
        <ApiKeys />
      </div>
      <Suspense fallback={<section className="panel screen-panel"><p className="lc-muted">Checking integrations…</p></section>}>
        <Integrations />
      </Suspense>
    </>
  );
}
