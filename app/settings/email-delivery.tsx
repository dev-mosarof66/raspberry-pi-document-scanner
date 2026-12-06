"use client";

import { useState } from "react";
import { useNotify, useUser } from "../_components/app-shell";
import { Icon } from "../_components/icon";

/** The signed-in user's email delivery: on/off and extra addresses. Saves to their account. */
export function EmailDelivery() {
  const { user, setUser, signOut } = useUser();
  const notify = useNotify();
  // What the user is typing; null means "show the saved addresses".
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(patch: { deliver?: boolean; extraRecipients?: string }) {
    setSaving(true);
    setError("");
    try {
      const res = await fetch("/api/auth/me", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setUser(data.user);
      if (patch.extraRecipients !== undefined) setDraft(null);
      notify(patch.deliver === undefined ? "Extra addresses saved" : data.user.deliver ? "Email delivery turned on" : "Email delivery turned off");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save");
    } finally {
      setSaving(false);
    }
  }

  const saved = user?.extraRecipients.join(", ") ?? "";
  const extra = draft ?? saved;
  const dirty = extra.split(/[,;\s]+/).filter(Boolean).join(", ") !== saved;

  return (
    <section className="panel screen-panel delivery-panel">
      <div className="panel-heading">
        <div><h2>Email delivery</h2><p>Every finished scan is emailed with its PDF, JSON and, for documents with line items, an Excel file. Gemini writes each message.</p></div>
        {user && <span className={`status-pill ${user.deliver ? "approved" : "failed"}`}><i />{user.deliver ? "On" : "Off"}</span>}
      </div>
      {!user ? <p className="lc-muted">Loading your account…</p> : (
        <div className="delivery-body">
          <div className="delivery-row">
            <span className="delivery-icon"><Icon name="mail" size={16} /></span>
            <div className="delivery-copy"><strong>{user.email}</strong><small>Your sign-in email · documents are sent here</small></div>
            <label className="switch" title={user.deliver ? "Turn off" : "Turn on"}>
              <input type="checkbox" role="switch" checked={user.deliver} disabled={saving} onChange={e => void save({ deliver: e.target.checked })} />
              <span aria-hidden />
              <span className="sr-only">Email documents to me</span>
            </label>
          </div>
          <form className="email-form" onSubmit={e => { e.preventDefault(); void save({ extraRecipients: extra }); }}>
            <label>Also send to
              <input type="text" inputMode="email" placeholder="colleague@example.com, client@example.com" value={extra} onChange={e => setDraft(e.target.value)} disabled={!user.deliver} />
            </label>
            {error && <p className="email-error"><Icon name="alert" size={13} /> {error}</p>}
            <div className="delivery-actions">
              <button className="primary-button" type="submit" disabled={saving || !dirty || !user.deliver}>{saving ? "Saving…" : "Save addresses"}</button>
              <button type="button" className="filter-button" onClick={() => void signOut()}><Icon name="logout" size={14} /> Sign out</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
