"use client";

import { useEffect, useState } from "react";
import type { Workspace } from "@/lib/workspace-options";
import { WorkspaceForm, saveWorkspaceRequest } from "../_components/workspace-form";

type Me = { user: { email: string; name: string | null }; workspace: Workspace | null; needsOnboarding: boolean };

const EMPTY: Workspace = { name: "", businessType: "", teamSize: null, country: null, documentTypes: [] };

/**
 * First sign-in setup. The first person creates the workspace; anyone who joins
 * later is only asked for their name. Finished setup goes to the dashboard.
 */
export function Onboarding() {
  const [me, setMe] = useState<Me | null>(null);

  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" }).then(async res => {
      if (res.status === 401) { window.location.replace("/login?next=/onboarding"); return; }
      const data = (await res.json()) as Me;
      if (!data.needsOnboarding) { window.location.replace("/dashboard"); return; }
      setMe(data);
    }).catch(() => {});
  }, []);

  if (!me) return <p className="login-muted">Loading…</p>;
  const creating = !me.workspace;

  return (
    <>
      <h1 className="onboarding-title">{creating ? "Set up your workspace" : `Join ${me.workspace!.name}`}</h1>
      <p className="login-muted onboarding-lead">
        {creating
          ? "A few details about your business. They name your workspace and help Folio write the emails it sends with each document."
          : `You're signed in as ${me.user.email}. Tell your team who you are.`}
      </p>
      <WorkspaceForm
        initial={{ yourName: me.user.name ?? "", workspace: me.workspace ?? EMPTY }}
        askName={!me.user.name}
        askWorkspace={creating}
        submitLabel={creating ? "Create workspace" : "Continue"}
        onSubmit={async v => {
          await saveWorkspaceRequest({ ...(me.user.name ? {} : { yourName: v.yourName }), ...(creating ? { workspace: v.workspace } : {}) });
          window.location.replace("/dashboard");
        }}
      />
    </>
  );
}
