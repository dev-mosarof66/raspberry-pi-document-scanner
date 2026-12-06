"use client";

import { useCallback, useMemo, useState } from "react";
import { AUTO_SCHEMA_ID, type ExtractionSchema, FIELD_TYPES, type FieldType, MAX_FIELDS, parseEditableJson, SCHEMA_TEMPLATES, type SchemaField, type SchemaInput, toEditableJson, toFieldKey } from "@/lib/schemas";
import { useJobs, useNotify } from "../_components/app-shell";
import { ConfirmDialog } from "../_components/confirm-dialog";
import { Icon } from "../_components/icon";

type Draft = SchemaInput & { id: string | null };

const NEW_FIELD: SchemaField = { key: "", label: "", type: "string", description: "", required: false };

function toDraft(s: ExtractionSchema | SchemaInput, id: string | null): Draft {
  return { id, name: s.name, description: s.description, fields: s.fields.map(f => ({ ...f })) };
}

const same = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json" } });
  const data = res.status === 204 ? {} : await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
  return data as T;
}

export function SchemaEditor({ initialSchemas, initialActiveId, autoJsonSchema }: { initialSchemas: ExtractionSchema[]; initialActiveId: string; autoJsonSchema: object }) {
  const { jobs } = useJobs();
  const notify = useNotify();
  const [schemas, setSchemas] = useState(initialSchemas);
  const [activeId, setActiveId] = useState(initialActiveId);
  const [selectedId, setSelectedId] = useState<string | null>(initialActiveId);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  // A confirmation waiting on the dialog: discarding unsaved edits, or deleting the selected schema.
  const [pending, setPending] = useState<{ kind: "discard"; action: () => void } | { kind: "delete" } | null>(null);
  const closePending = useCallback(() => setPending(null), []);
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"form" | "json">("form");
  // Text typed in the JSON editor; null means "show the current form as JSON".
  const [jsonText, setJsonText] = useState<string | null>(null);
  const [jsonError, setJsonError] = useState<string | null>(null);

  const selected = schemas.find(s => s.id === selectedId) ?? null;
  const editingNew = draft !== null && draft.id === null;
  const isAuto = !editingNew && selectedId === AUTO_SCHEMA_ID;
  // The form shows the draft once the user starts typing, otherwise the saved schema.
  const form: Draft | null = draft ?? (selected && !isAuto ? toDraft(selected, selected.id) : null);
  const dirty = draft !== null && (editingNew || !selected || !same(draft, toDraft(selected, selected.id)));

  const usage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const j of jobs) if (j.schema) counts.set(j.schema.id, (counts.get(j.schema.id) ?? 0) + 1);
    return counts;
  }, [jobs]);

  /** Runs `action` now, or after the user confirms discarding unsaved changes. */
  function guardDiscard(action: () => void) {
    if (dirty) setPending({ kind: "discard", action });
    else action();
  }

  function select(id: string) {
    if (id === selectedId && !editingNew) return;
    guardDiscard(() => {
      setSelectedId(id);
      setDraft(null);
      setError(null);
      resetJson();
    });
  }

  function resetJson() {
    setJsonText(null);
    setJsonError(null);
  }

  function editJson(text: string) {
    setJsonText(text);
    const parsed = parseEditableJson(text);
    if (parsed.ok) {
      setDraft({ ...parsed.value, id: form?.id ?? null });
      setJsonError(null);
    } else {
      setJsonError(parsed.error);
    }
  }

  function switchMode(next: "form" | "json") {
    if (next === mode) return;
    if (next === "form" && jsonError) {
      notify("Fix the JSON before switching back to the form");
      return;
    }
    resetJson();
    setMode(next);
  }

  function startNew(template?: SchemaInput) {
    guardDiscard(() => {
      setSelectedId(null);
      setDraft(toDraft(template ?? { name: "", description: "", fields: [{ ...NEW_FIELD }] }, null));
      setError(null);
      resetJson();
    });
  }

  function edit(change: (d: Draft) => Draft) {
    if (form) setDraft(change(form));
  }

  function editField(i: number, patch: Partial<SchemaField>) {
    edit(d => ({ ...d, fields: d.fields.map((f, j) => (j === i ? { ...f, ...patch } : f)) }));
  }

  function moveField(i: number, by: -1 | 1) {
    edit(d => {
      const fields = [...d.fields];
      [fields[i], fields[i + by]] = [fields[i + by], fields[i]];
      return { ...d, fields };
    });
  }

  async function save() {
    if (!form) return;
    setBusy(true);
    setError(null);
    try {
      const body = JSON.stringify({ name: form.name, description: form.description, fields: form.fields });
      const { schema } = form.id
        ? await request<{ schema: ExtractionSchema }>(`/api/schemas/${form.id}`, { method: "PUT", body })
        : await request<{ schema: ExtractionSchema }>("/api/schemas", { method: "POST", body });
      setSchemas(list => (form.id ? list.map(s => (s.id === schema.id ? schema : s)) : [...list, schema]));
      setSelectedId(schema.id);
      setDraft(null);
      resetJson();
      notify(form.id ? `Saved ${schema.name}` : `Created ${schema.name}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  }

  function remove() {
    if (selected) setPending({ kind: "delete" });
  }

  async function confirmRemove() {
    if (!selected) return;
    setBusy(true);
    try {
      await request(`/api/schemas/${selected.id}`, { method: "DELETE" });
      setSchemas(list => list.filter(s => s.id !== selected.id));
      if (activeId === selected.id) setActiveId(AUTO_SCHEMA_ID);
      setSelectedId(AUTO_SCHEMA_ID);
      setDraft(null);
      notify(`Deleted ${selected.name}`);
    } catch (err) {
      notify(`Couldn't delete: ${err instanceof Error ? err.message : "unknown error"}`);
    } finally {
      setBusy(false);
      setPending(null);
    }
  }

  async function activate(id: string) {
    if (id === activeId) return;
    try {
      await request("/api/schemas/active", { method: "POST", body: JSON.stringify({ id }) });
      setActiveId(id);
      notify(`New scans will use the ${schemas.find(s => s.id === id)?.name} schema`);
    } catch (err) {
      notify(`Couldn't switch: ${err instanceof Error ? err.message : "unknown error"}`);
    }
  }

  return (
    <section className="schema-layout">
      <div className="panel screen-panel">
        <div className="panel-heading"><div><h2>Schemas</h2><p>The active schema is used for every new scan</p></div></div>
        <div className="schema-list thin-scroll" role="radiogroup" aria-label="Active schema">
          {schemas.map(s => {
            const active = s.id === activeId;
            const count = usage.get(s.id) ?? 0;
            return (
              <div key={s.id} className={`schema-item ${s.id === selectedId && !editingNew ? "selected" : ""}`}>
                <button type="button" role="radio" aria-checked={active} aria-label={`Make ${s.name} active`} title={active ? "Active" : "Make active"} className={`engine-radio ${active ? "on" : ""}`} onClick={() => activate(s.id)}>
                  {active && <Icon name="check" size={11} />}
                </button>
                <button type="button" className="schema-item-body" onClick={() => select(s.id)}>
                  <strong>{s.name}{active && <span className="count-pill">active</span>}</strong>
                  <span>{s.id === AUTO_SCHEMA_ID ? "Built in · fields chosen per document" : `${s.fields.length} fields`}{count ? ` · ${count} ${count === 1 ? "scan" : "scans"}` : ""}</span>
                </button>
              </div>
            );
          })}
          {editingNew && (
            <div className="schema-item selected"><span className="engine-radio" /><span className="schema-item-body"><strong>{draft.name || "New schema"}</strong><span>Not saved yet</span></span></div>
          )}
        </div>
        <div className="schema-new">
          <span>New schema</span>
          <div>
            <button type="button" className="filter-button" onClick={() => startNew()}><Icon name="plus" size={12} /> Blank</button>
            {SCHEMA_TEMPLATES.map(t => <button key={t.name} type="button" className="filter-button" onClick={() => startNew(t)}>{t.name}</button>)}
          </div>
        </div>
      </div>

      <div className="panel screen-panel">
        {isAuto || !form ? (
          <>
            <div className="panel-heading"><div><h2>Auto-detect <span className="count-pill">built in</span></h2><p>Gemini identifies the document type and picks the key fields itself</p></div></div>
            <p className="schema-note">Use Auto-detect when scans are a mix of document types. Create a schema when you scan the same kind of document repeatedly and want the same fields every time, for example an invoice number, date and total for every invoice.</p>
            <pre className="lc-pre schema-json thin-scroll">{JSON.stringify(autoJsonSchema, null, 2)}</pre>
          </>
        ) : (
          <>
            <div className="panel-heading">
              <div><h2>{editingNew ? "New schema" : form.name || "Untitled"}{dirty && <span className="count-pill">unsaved</span>}</h2><p>Gemini fills in exactly these fields · missing values are left empty</p></div>
              <div className="schema-actions">
                {!editingNew && selected && selected.id !== activeId && <button type="button" className="filter-button" onClick={() => activate(selected.id)} disabled={busy}><Icon name="check" size={12} /> Make active</button>}
                {!editingNew && <button type="button" className="lc-retry" onClick={remove} disabled={busy}><Icon name="close" size={12} /> Delete</button>}
              </div>
            </div>

            <div className="schema-form">
              <div className="schema-tabs" role="tablist" aria-label="Editor">
                <button type="button" role="tab" aria-selected={mode === "form"} className={mode === "form" ? "on" : ""} onClick={() => switchMode("form")}>Fields</button>
                <button type="button" role="tab" aria-selected={mode === "json"} className={mode === "json" ? "on" : ""} onClick={() => switchMode("json")}>JSON</button>
                <span>{mode === "json" ? "JSON Schema · paste one from LlamaExtract or another tool" : `${form.fields.length} of ${MAX_FIELDS} fields`}</span>
              </div>
              {mode === "json" ? (
                <div className="schema-json-editor">
                  <textarea className="thin-scroll" spellCheck={false} aria-label="Schema as JSON" aria-invalid={!!jsonError}
                    value={jsonText ?? JSON.stringify(toEditableJson(form), null, 2)}
                    onChange={e => editJson(e.target.value)}
                    onKeyDown={e => {
                      if (e.key !== "Tab") return;
                      e.preventDefault();
                      const t = e.currentTarget;
                      const { selectionStart: a, selectionEnd: b, value } = t;
                      editJson(value.slice(0, a) + "  " + value.slice(b));
                      requestAnimationFrame(() => t.setSelectionRange(a + 2, a + 2));
                    }} />
                  {jsonError
                    ? <p className="email-error"><Icon name="alert" size={13} /> {jsonError}</p>
                    : <p className="lc-muted schema-hint">Valid · field types: string, number, boolean, string with &quot;format&quot;: &quot;date&quot;, array of strings</p>}
                </div>
              ) : (
              <div className="schema-scroll thin-scroll">
              <div className="schema-meta">
                <label>Name<input type="text" value={form.name} maxLength={60} placeholder="e.g. Invoice" onChange={e => edit(d => ({ ...d, name: e.target.value }))} /></label>
                <label>Description<input type="text" value={form.description} maxLength={500} placeholder="What kind of document this is for" onChange={e => edit(d => ({ ...d, description: e.target.value }))} /></label>
              </div>

              <div className="sf-table">
                <div className="sf-row sf-head"><span>FIELD</span><span>TYPE</span><span>INSTRUCTIONS FOR THE MODEL</span><span>REQUIRED</span><span /></div>
                {form.fields.map((f, i) => (
                  <div key={i} className="sf-row">
                    <span className="sf-name">
                      <input type="text" value={f.label} maxLength={60} placeholder="Field name" aria-label="Field name" onChange={e => editField(i, { label: e.target.value, key: toFieldKey(e.target.value) })} />
                      <small>{f.key || toFieldKey(f.label) || "key"}</small>
                    </span>
                    <select value={f.type} aria-label="Type" onChange={e => editField(i, { type: e.target.value as FieldType })}>
                      {FIELD_TYPES.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                    </select>
                    <input type="text" value={f.description} maxLength={300} placeholder="What to look for, format hints" aria-label="Instructions" onChange={e => editField(i, { description: e.target.value })} />
                    <label className="sf-check"><input type="checkbox" checked={f.required} onChange={e => editField(i, { required: e.target.checked })} /><span className="sr-only">Required</span></label>
                    <span className="sf-tools">
                      <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => moveField(i, -1)}>↑</button>
                      <button type="button" aria-label="Move down" disabled={i === form.fields.length - 1} onClick={() => moveField(i, 1)}>↓</button>
                      <button type="button" aria-label="Remove field" disabled={form.fields.length === 1} onClick={() => edit(d => ({ ...d, fields: d.fields.filter((_, j) => j !== i) }))}><Icon name="close" size={12} /></button>
                    </span>
                  </div>
                ))}
              </div>
              <button type="button" className="filter-button sf-add" disabled={form.fields.length >= MAX_FIELDS} onClick={() => edit(d => ({ ...d, fields: [...d.fields, { ...NEW_FIELD }] }))}><Icon name="plus" size={12} /> Add field</button>
              </div>
              )}

              {error && <p className="email-error"><Icon name="alert" size={13} /> {error}</p>}
              <div className="schema-save">
                <button type="button" className="primary-button" onClick={save} disabled={busy || !dirty || (mode === "json" && !!jsonError)}><Icon name="check" size={14} /> {busy ? "Saving…" : editingNew ? "Create schema" : "Save changes"}</button>
                {dirty && <button type="button" className="filter-button" onClick={() => { setDraft(null); setError(null); resetJson(); if (editingNew) setSelectedId(activeId); }}>Discard</button>}
              </div>
              {!editingNew && <p className="lc-muted schema-hint">Devices can request this schema per scan with <code>-F &quot;schema={form.name}&quot;</code></p>}
            </div>
          </>
        )}
      </div>

      {pending?.kind === "discard" && (
        <ConfirmDialog title="Discard unsaved changes?" icon="alert" tone="warning" confirmLabel="Discard" onCancel={closePending}
          onConfirm={() => { const run = pending.action; setPending(null); run(); }}>
          <p>Your edits to this schema haven&apos;t been saved. If you continue, they&apos;ll be lost.</p>
        </ConfirmDialog>
      )}
      {pending?.kind === "delete" && selected && (
        <ConfirmDialog title="Delete this schema?" busy={busy} onConfirm={() => void confirmRemove()} onCancel={closePending}>
          <p>The <strong>{selected.name}</strong> schema will be permanently deleted. Documents already generated with it are kept.</p>
          <p>This can&apos;t be undone.</p>
        </ConfirmDialog>
      )}
    </section>
  );
}
