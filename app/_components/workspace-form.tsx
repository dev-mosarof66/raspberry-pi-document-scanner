"use client";

import { useState } from "react";
import { BUSINESS_TYPES, DOCUMENT_TYPES, TEAM_SIZES, type Workspace } from "@/lib/workspace-options";
import { Icon } from "./icon";

export type WorkspaceFormValue = { yourName: string; workspace: Workspace };

/**
 * Workspace details form, used by onboarding and Settings.
 * `askName` shows "Your name"; `askWorkspace` shows the workspace fields.
 */
export function WorkspaceForm({ initial, askName, askWorkspace, submitLabel, onSubmit }: {
  initial: WorkspaceFormValue;
  askName: boolean;
  askWorkspace: boolean;
  submitLabel: string;
  onSubmit: (value: WorkspaceFormValue) => Promise<void>;
}) {
  const [value, setValue] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ws = value.workspace;
  const setWs = (patch: Partial<Workspace>) => setValue(v => ({ ...v, workspace: { ...v.workspace, ...patch } }));
  const toggleDoc = (d: string) => setWs({ documentTypes: ws.documentTypes.includes(d) ? ws.documentTypes.filter(x => x !== d) : [...ws.documentTypes, d] });

  const ready = (!askName || value.yourName.trim()) && (!askWorkspace || (ws.name.trim() && ws.businessType));

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await onSubmit(value);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login-form workspace-form" onSubmit={submit}>
      {askName && (
        <label>Your name
          <input autoFocus autoComplete="name" required maxLength={80} placeholder="e.g. Mosarof Hossain" value={value.yourName} onChange={e => setValue(v => ({ ...v, yourName: e.target.value }))} />
        </label>
      )}
      {askWorkspace && <>
        <label>Workspace name
          <input autoFocus={!askName} required maxLength={80} placeholder="Your company or team" value={ws.name} onChange={e => setWs({ name: e.target.value })} />
        </label>
        <label>Type of business
          <select required value={ws.businessType} onChange={e => setWs({ businessType: e.target.value })}>
            <option value="" disabled>Choose one</option>
            {BUSINESS_TYPES.map(b => <option key={b}>{b}</option>)}
          </select>
        </label>
        <div className="workspace-form-row">
          <label>Team size
            <select value={ws.teamSize ?? ""} onChange={e => setWs({ teamSize: e.target.value || null })}>
              <option value="">Prefer not to say</option>
              {TEAM_SIZES.map(t => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Country
            <input autoComplete="country-name" maxLength={60} placeholder="e.g. Bangladesh" value={ws.country ?? ""} onChange={e => setWs({ country: e.target.value || null })} />
          </label>
        </div>
        <fieldset className="workspace-docs">
          <legend>Documents you scan most <span>(optional)</span></legend>
          <div className="screen-chips">
            {DOCUMENT_TYPES.map(d => (
              <button type="button" key={d} aria-pressed={ws.documentTypes.includes(d)} className={ws.documentTypes.includes(d) ? "active" : ""} onClick={() => toggleDoc(d)}>
                {ws.documentTypes.includes(d) && <Icon name="check" size={11} />} {d}
              </button>
            ))}
          </div>
        </fieldset>
      </>}
      {error && <p className="login-error"><Icon name="alert" size={13} /> {error}</p>}
      <button className="primary-button login-submit" type="submit" disabled={busy || !ready}>{busy ? "Saving…" : submitLabel}</button>
    </form>
  );
}

/** PUT /api/workspace; throws with the server's message on failure. */
export async function saveWorkspaceRequest(body: { yourName?: string; workspace?: Workspace }) {
  const res = await fetch("/api/workspace", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as { name?: string; workspace?: Workspace };
}
