"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Icon } from "./icon";

type Props = {
  initials: string;
  name: string | null;
  email: string | null;
  workspaceName: string | null;
  role: "owner" | "member" | null;
  onSignOut: () => Promise<void>;
};

/** The avatar in the header: opens a small menu with the account, Settings and Sign out. */
export function ProfileMenu({ initials, name, email, workspaceName, role, onSignOut }: Props) {
  const [open, setOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => { if (!root.current?.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); button.current?.focus(); } };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function signOut() {
    setSigningOut(true);
    await onSignOut(); // navigates to /login
  }

  return (
    <div className="profile-menu" ref={root}>
      <button
        ref={button}
        className="top-avatar"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={email ? `Account menu for ${email}` : "Account menu"}
        title={email ?? undefined}
        onClick={() => setOpen(o => !o)}
      >
        {initials}
      </button>
      {open && (
        <div className="profile-pop" role="menu">
          <div className="profile-pop-head">
            <span className="profile-avatar">{initials}</span>
            <span className="profile-pop-copy">
              <strong>{name ?? email ?? "Your account"}</strong>
              {name && email && <small>{email}</small>}
              {workspaceName && <small>{workspaceName}{role ? ` · ${role === "owner" ? "Owner" : "Member"}` : ""}</small>}
            </span>
          </div>
          <Link role="menuitem" className="profile-pop-item" href="/settings" onClick={() => setOpen(false)}>
            <Icon name="settings" size={15} /> Settings
          </Link>
          <button role="menuitem" className="profile-pop-item danger" disabled={signingOut} onClick={() => void signOut()}>
            <Icon name="logout" size={15} /> {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      )}
    </div>
  );
}
