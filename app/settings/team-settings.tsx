"use client";

import { useCallback, useEffect, useState } from "react";
import type { Invite, Member } from "@/lib/workspace";
import { useNotify, useUser } from "../_components/app-shell";
import { ConfirmDialog } from "../_components/confirm-dialog";
import { Icon } from "../_components/icon";

type Team = { members: Member[]; invites: Invite[]; you: { id: string; role: "owner" | "member" } };
type Loaded = { team: Team } | { error: string };

async function fetchTeam(): Promise<Loaded> {
  const res = await fetch("/api/team", { cache: "no-store" });
  const data = await res.json().catch(() => ({}));
  return res.ok ? { team: data } : { error: data.error ?? `Couldn't load the team (HTTP ${res.status})` };
}

type Pending = { kind: "member"; member: Member } | { kind: "invite"; email: string };

/** Who is in this workspace. Owners can invite people by email and remove them. */
export function TeamSettings() {
  const { workspace } = useUser();
  const notify = useNotify();
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);

  const apply = useCallback((r: Loaded) => { if ("team" in r) setTeam(r.team); else setError(r.error); }, []);
  const load = useCallback(() => fetchTeam().then(apply), [apply]);

  useEffect(() => {
    let live = true;
    void fetchTeam().then(r => { if (live) apply(r); });
    return () => { live = false; };
  }, [apply]);

  async function invite(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/team/invites", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
      notify(`Invite sent to ${data.invite.email}`);
      setEmail("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't send the invite");
    } finally {
      setSending(false);
    }
  }

  async function confirm(p: Pending) {
    setBusy(true);
    try {
      const res = p.kind === "member"
        ? await fetch(`/api/team/members/${encodeURIComponent(p.member.id)}`, { method: "DELETE" })
        : await fetch("/api/team/invites", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: p.email }) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? `HTTP ${res.status}`);
      notify(p.kind === "member" ? `Removed ${p.member.name ?? p.member.email}` : `Invite to ${p.email} cancelled`);
      setPending(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't update the team");
      setPending(null);
    } finally {
      setBusy(false);
    }
  }

  const owner = team?.you.role === "owner";

  return (
    <section className="panel screen-panel team-panel">
      <div className="panel-heading">
        <div><h2>Team</h2><p>Everyone here shares {workspace?.name ?? "this workspace"}: its scans, schemas, devices and settings.</p></div>
        {team && <span className="count-pill">{team.members.length}</span>}
      </div>
      {!team ? <p className="lc-muted">{error || "Loading the team…"}</p> : (
        <>
          <ul className="team-list">
            {team.members.map(m => (
              <li key={m.id}>
                <span className="team-avatar" aria-hidden>{(m.name ?? m.email).slice(0, 1).toUpperCase()}</span>
                <span className="lc-job"><strong>{m.name ?? m.email}{m.id === team.you.id && " (you)"}</strong><small>{m.email}</small></span>
                <span className={`team-role ${m.role}`}>{m.role === "owner" ? "Owner" : "Member"}</span>
                {owner && m.id !== team.you.id && (
                  <button type="button" className="icon-button" title={`Remove ${m.email}`} aria-label={`Remove ${m.email}`} onClick={() => setPending({ kind: "member", member: m })}><Icon name="trash" size={15} /></button>
                )}
              </li>
            ))}
            {team.invites.map(i => (
              <li key={i.email} className="team-invite">
                <span className="team-avatar" aria-hidden><Icon name="mail" size={14} /></span>
                <span className="lc-job"><strong>{i.email}</strong><small>Invited · joins when they sign in</small></span>
                <span className="team-role invited">Invited</span>
                {owner && (
                  <button type="button" className="icon-button" title={`Cancel invite to ${i.email}`} aria-label={`Cancel invite to ${i.email}`} onClick={() => setPending({ kind: "invite", email: i.email })}><Icon name="trash" size={15} /></button>
                )}
              </li>
            ))}
          </ul>
          {owner ? (
            <form className="key-form" onSubmit={invite}>
              <input type="email" placeholder="teammate@example.com" value={email} onChange={e => setEmail(e.target.value)} aria-label="Email to invite" required />
              <button className="primary-button" type="submit" disabled={sending || !email.trim()}>{sending ? "Sending…" : "Invite"}</button>
            </form>
          ) : <p className="lc-muted">Only workspace owners can invite or remove people.</p>}
          {error && <p className="email-error"><Icon name="alert" size={13} /> {error}</p>}
        </>
      )}

      {pending && (
        <ConfirmDialog
          title={pending.kind === "member" ? `Remove ${pending.member.name ?? pending.member.email}?` : `Cancel the invite to ${pending.email}?`}
          confirmLabel={pending.kind === "member" ? "Remove" : "Cancel invite"}
          busyLabel="Working…"
          busy={busy}
          onConfirm={() => void confirm(pending)}
          onCancel={() => setPending(null)}
        >
          {pending.kind === "member"
            ? "They are signed out and lose access to this workspace. Scans they sent stay. They can be invited again later."
            : "The invite link stops working. You can invite them again later."}
        </ConfirmDialog>
      )}
    </section>
  );
}
