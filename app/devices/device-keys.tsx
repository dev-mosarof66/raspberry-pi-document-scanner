"use client";

import { useEffect, useState } from "react";
import type { DeviceKey } from "@/lib/device-keys";
import { useNotify } from "../_components/app-shell";
import { ConfirmDialog } from "../_components/confirm-dialog";
import { CopyCode } from "../_components/copy-code";
import { Icon } from "../_components/icon";
import { formatDateTime } from "../_components/job-ui";

/** Device API keys for this workspace: create (secret shown once), list, revoke. */
export function DeviceKeys({ host }: { host: string }) {
  const notify = useNotify();
  const [keys, setKeys] = useState<DeviceKey[] | null>(null);
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [secret, setSecret] = useState<{ name: string; value: string } | null>(null);
  const [revoking, setRevoking] = useState<DeviceKey | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let live = true;
    void (async () => {
      const res = await fetch("/api/device-keys", { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!live) return;
      if (res.ok) setKeys(data.keys);
      else setError(data.error ?? `Couldn't load keys (HTTP ${res.status})`);
    })();
    return () => { live = false; };
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    setError("");
    try {
      const res = await fetch("/api/device-keys", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      setSecret({ name: data.key.name, value: data.secret });
      setKeys(k => [data.key, ...(k ?? [])]);
      setName("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the key");
    } finally {
      setCreating(false);
    }
  }

  async function revoke(key: DeviceKey) {
    setBusy(true);
    try {
      const res = await fetch(`/api/device-keys/${encodeURIComponent(key.id)}`, { method: "DELETE" });
      if (!res.ok && res.status !== 404) throw new Error(`HTTP ${res.status}`);
      setKeys(k => (k ?? []).filter(x => x.id !== key.id));
      notify(`Revoked “${key.name}”`);
      setRevoking(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't revoke the key");
    } finally {
      setBusy(false);
    }
  }

  const keyValue = secret?.value ?? "<your device key>";

  return (
    <div className="panel screen-panel">
      <div className="panel-heading"><div><h2>Connect a Raspberry Pi</h2><p>Each device sends scans with a key for this workspace</p></div></div>

      <form className="key-form" onSubmit={create}>
        <input type="text" placeholder="Device name, e.g. Front desk Pi" value={name} maxLength={60} onChange={e => setName(e.target.value)} aria-label="Device name" />
        <button className="primary-button" type="submit" disabled={creating || !name.trim()}>{creating ? "Creating…" : "Create key"}</button>
      </form>
      {error && <p className="email-error"><Icon name="alert" size={13} /> {error}</p>}

      {secret && (
        <div className="key-reveal" role="status">
          <strong><Icon name="check" size={14} /> Key for {secret.name}</strong>
          <span>Copy it now. It won&apos;t be shown again.</span>
          <CopyCode className="screen-code" code={secret.value} />
        </div>
      )}

      <p className="screen-copy">Copy <code>raspberry-pi/scanner_agent.py</code> to the Pi and run it with the key. Full setup is in <code>raspberry-pi/README.md</code>.</p>
      <CopyCode className="screen-code" code={`python3 scanner_agent.py \\\n     --server http://${host} \\\n     --key ${keyValue} \\\n     --device-id "Scanner Pi 01" \\\n     --trigger button`} />

      <h3 className="key-heading">Active keys {keys && <span className="count-pill">{keys.length}</span>}</h3>
      {keys === null ? <p className="lc-muted">Loading keys…</p> : keys.length === 0 ? (
        <p className="lc-muted">No keys yet. Create one for each device.</p>
      ) : (
        <ul className="key-list">
          {keys.map(k => (
            <li key={k.id}>
              <span className="device-icon"><Icon name="cpu" /></span>
              <span className="lc-job"><strong>{k.name}</strong><small><code>{k.prefix}…</code> · {k.lastUsedAt ? `last used ${formatDateTime(k.lastUsedAt)}` : "never used"}</small></span>
              <button type="button" className="icon-button" title={`Revoke ${k.name}`} aria-label={`Revoke ${k.name}`} onClick={() => setRevoking(k)}><Icon name="trash" size={15} /></button>
            </li>
          ))}
        </ul>
      )}

      {revoking && (
        <ConfirmDialog title={`Revoke “${revoking.name}”?`} confirmLabel="Revoke key" busyLabel="Revoking…" busy={busy} onConfirm={() => void revoke(revoking)} onCancel={() => setRevoking(null)}>
          Devices using this key will stop uploading straight away. Scans already sent are kept.
        </ConfirmDialog>
      )}
    </div>
  );
}
