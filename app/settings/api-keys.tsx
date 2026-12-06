"use client";

import { useCallback, useEffect, useState } from "react";
import type { KeyProvider, KeyStatus } from "@/lib/api-keys";
import { useNotify, useUser } from "../_components/app-shell";
import { ConfirmDialog } from "../_components/confirm-dialog";
import { Icon } from "../_components/icon";

type Loaded = { keys: KeyStatus[]; canStore: boolean } | { error: string };

async function fetchKeys(): Promise<Loaded> {
  const res = await fetch("/api/workspace/keys", { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  return res.ok ? data : { error: data.error ?? `Couldn't load API keys (HTTP ${res.status})` };
}

const ABOUT: Record<KeyProvider, { use: string; getUrl: string; placeholder: string }> = {
  gemini: { use: "Reads scans, structures documents and writes delivery emails", getUrl: "https://aistudio.google.com/apikey", placeholder: "AIza…" },
  llamaparse: { use: "Optional text extraction engine, picked on the AI models screen", getUrl: "https://cloud.llamaindex.ai/api-key", placeholder: "llx-…" },
};

function describe(k: KeyStatus) {
  if (k.source === "workspace") return `Your key ····${k.hint ?? ""}${k.updatedAt ? ` · added ${new Date(k.updatedAt).toLocaleDateString()}` : ""}`;
  if (k.source === "server") return "Using the server's key until you add your own";
  return k.provider === "gemini" ? "No key: scans will fail until you add one" : "No key: LlamaParse can't be selected";
}

/** The workspace's own Gemini and LlamaParse keys. Everyone sees the status; owners can add, replace and remove keys. */
export function ApiKeys() {
  const { user } = useUser();
  const notify = useNotify();
  const owner = user?.role === "owner";
  const [state, setState] = useState<{ keys: KeyStatus[]; canStore: boolean } | null>(null);
  const [loadError, setLoadError] = useState("");
  const [drafts, setDrafts] = useState<Partial<Record<KeyProvider, string>>>({});
  const [errors, setErrors] = useState<Partial<Record<KeyProvider, string>>>({});
  const [saving, setSaving] = useState<KeyProvider | null>(null);
  const [removing, setRemoving] = useState<KeyStatus | null>(null);

  const apply = useCallback((r: Loaded) => { if ("error" in r) setLoadError(r.error); else setState(r); }, []);

  useEffect(() => {
    let live = true;
    void fetchKeys().then(r => { if (live) apply(r); });
    return () => { live = false; };
  }, [apply]);

  async function save(provider: KeyProvider, key: string | null) {
    setSaving(provider);
    setErrors(e => ({ ...e, [provider]: "" }));
    try {
      const res = await fetch("/api/workspace/keys", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ provider, key }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setState(s => (s ? { ...s, keys: data.keys } : s));
      setDrafts(d => ({ ...d, [provider]: "" }));
      const name = data.keys.find((k: KeyStatus) => k.provider === provider)?.name ?? provider;
      notify(key ? `${name} key saved` : `${name} key removed`);
      return true;
    } catch (err) {
      setErrors(e => ({ ...e, [provider]: err instanceof Error ? err.message : "Couldn't save the key" }));
      return false;
    } finally {
      setSaving(null);
    }
  }

  return (
    <section id="api-keys" className="panel screen-panel delivery-panel">
      <div className="panel-heading">
        <div><h2>API keys</h2><p>{owner ? "Use your workspace's own keys. They're encrypted and only used for your scans." : "Only workspace owners can change the keys."}</p></div>
      </div>
      {loadError ? <p className="email-error"><Icon name="alert" size={13} /> {loadError}</p>
        : !state ? <p className="lc-muted">Loading…</p>
        : (
          <div className="delivery-body">
            {owner && !state.canStore && <p className="email-error"><Icon name="alert" size={13} /> Keys can&apos;t be saved yet: set ENCRYPTION_KEY in the server&apos;s .env.local.</p>}
            {state.keys.map(k => {
              const about = ABOUT[k.provider];
              const draft = drafts[k.provider] ?? "";
              const busy = saving === k.provider;
              return (
                <div key={k.provider} className="api-key">
                  <div className="delivery-row">
                    <span className="delivery-icon"><Icon name="key" size={16} /></span>
                    <div className="delivery-copy"><strong>{k.name}</strong><small title={about.use}>{describe(k)}</small></div>
                    <span className={`status-pill ${k.source === "none" ? "failed" : "approved"}`}><i />{k.source === "workspace" ? "Your key" : k.source === "server" ? "Server" : "Missing"}</span>
                  </div>
                  {owner && (
                    <form className="api-key-form" onSubmit={e => { e.preventDefault(); if (draft.trim()) void save(k.provider, draft); }}>
                      <input
                        type="password"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={`${k.name} API key`}
                        placeholder={k.source === "workspace" ? "Paste a new key to replace it" : `Paste your ${k.name} key (${about.placeholder})`}
                        value={draft}
                        disabled={busy || !state.canStore}
                        onChange={e => setDrafts(d => ({ ...d, [k.provider]: e.target.value }))}
                      />
                      <button className="primary-button" type="submit" disabled={busy || !draft.trim() || !state.canStore}>{busy ? "Checking…" : k.source === "workspace" ? "Replace" : "Save"}</button>
                      {k.source === "workspace" && (
                        <button type="button" className="filter-button" disabled={busy} onClick={() => setRemoving(k)}><Icon name="trash" size={14} /> Remove</button>
                      )}
                    </form>
                  )}
                  {errors[k.provider] && <p className="email-error"><Icon name="alert" size={13} /> {errors[k.provider]}</p>}
                  {owner && <a className="api-key-link" href={about.getUrl} target="_blank" rel="noreferrer">Get a {k.name} key <Icon name="external" size={11} /></a>}
                </div>
              );
            })}
          </div>
        )}
      {removing && (
        <ConfirmDialog
          title={`Remove the ${removing.name} key?`}
          confirmLabel="Remove"
          busyLabel="Removing…"
          busy={saving === removing.provider}
          onCancel={() => setRemoving(null)}
          onConfirm={async () => { if (await save(removing.provider, null)) setRemoving(null); }}
        >
          {removing.provider === "gemini"
            ? "New scans will use the server's Gemini key if there is one, otherwise they will fail until you add a key."
            : "New scans will use the server's LlamaParse key if there is one, otherwise LlamaParse can't be used."}
        </ConfirmDialog>
      )}
    </section>
  );
}
