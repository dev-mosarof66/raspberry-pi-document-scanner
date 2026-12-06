"use client";

import { useState } from "react";
import { useNotify, useUser } from "../_components/app-shell";
import { WorkspaceForm, saveWorkspaceRequest } from "../_components/workspace-form";

/** Edit your workspace (owners only) and your own name. */
export function WorkspaceSettings() {
  const { user, workspace, setUser, setWorkspace } = useUser();
  const notify = useNotify();
  const [version, setVersion] = useState(0);

  return (
    <section className="panel screen-panel delivery-panel">
      <div className="panel-heading"><div><h2>Workspace</h2><p>{user?.role === "member" ? "Only owners can change the workspace details. You can change your name." : "Shared by your team. Used in the sidebar and in the emails Folio sends."}</p></div></div>
      {!user || !workspace ? <p className="lc-muted">Loading…</p> : (
        <WorkspaceForm
          key={version}
          initial={{ yourName: user.name ?? "", workspace }}
          askName
          askWorkspace={user.role === "owner"}
          submitLabel={user.role === "owner" ? "Save workspace" : "Save name"}
          onSubmit={async v => {
            const saved = await saveWorkspaceRequest({ yourName: v.yourName, ...(user.role === "owner" ? { workspace: v.workspace } : {}) });
            if (saved.workspace) setWorkspace(saved.workspace);
            if (saved.name) setUser({ ...user, name: saved.name });
            setVersion(n => n + 1);
            notify(user.role === "owner" ? "Workspace saved" : "Name saved");
          }}
        />
      )}
    </section>
  );
}
