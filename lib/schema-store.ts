import "server-only";
import { randomUUID } from "node:crypto";
import { readFile, rename } from "node:fs/promises";
import path from "node:path";
import { DEFAULT_WORKSPACE_ID, db, ensureSchema } from "./db";
import { AUTO_SCHEMA, AUTO_SCHEMA_ID, type ExtractionSchema, type SchemaField, type SchemaInput } from "./schemas";
import { getWorkspaceSettings, updateWorkspaceSettings } from "./workspace";

// Custom extraction schemas, one set per workspace, in Postgres. The built-in
// Auto-detect schema belongs to every workspace and can't be changed.

type Row = { id: string; name: string; description: string; fields: SchemaField[]; created: string; updated: string };
const toSchema = (r: Row): ExtractionSchema => ({
  id: r.id, name: r.name, description: r.description, fields: r.fields,
  createdAt: Math.round(Number(r.created)), updatedAt: Math.round(Number(r.updated)),
});

// Schemas from the single-workspace version lived in data/schemas.json. They are
// imported into the default workspace once, and the file is renamed.
const LEGACY_FILE = path.join(process.cwd(), "data", "schemas.json");
const g = globalThis as typeof globalThis & { __schemaImport?: Promise<void> };

function ready() {
  return (g.__schemaImport ??= (async () => {
    await ensureSchema();
    const sql = db();
    if (!sql) return;
    let legacy: { activeId?: string; schemas?: ExtractionSchema[] };
    try {
      legacy = JSON.parse(await readFile(LEGACY_FILE, "utf8"));
    } catch {
      return; // nothing to import
    }
    // Only when there is pre-multi-tenant data to join; a fresh database doesn't get an ownerless workspace.
    const [present] = (await sql`select 1 from workspaces where id = ${DEFAULT_WORKSPACE_ID}`) as unknown[];
    if (!present) return;
    for (const s of legacy.schemas ?? []) {
      await sql`
        insert into extraction_schemas (id, workspace_id, name, description, fields, created_at, updated_at)
        values (${s.id}, ${DEFAULT_WORKSPACE_ID}, ${s.name}, ${s.description ?? ""}, ${JSON.stringify(s.fields)}::jsonb,
                to_timestamp(${s.createdAt} / 1000.0), to_timestamp(${s.updatedAt} / 1000.0))
        on conflict (id) do nothing`;
    }
    if (legacy.activeId && legacy.activeId !== AUTO_SCHEMA_ID) {
      await sql`update workspaces set active_schema_id = ${legacy.activeId} where id = ${DEFAULT_WORKSPACE_ID} and active_schema_id is null`;
    }
    await rename(LEGACY_FILE, `${LEGACY_FILE}.imported`);
    console.log(`[schemas] imported ${legacy.schemas?.length ?? 0} schema(s) into the default workspace`);
  })().catch(err => {
    g.__schemaImport = undefined;
    throw err;
  }));
}

function sql() {
  const client = db();
  if (!client) throw new Error("Custom schemas need a database. Set DATABASE_URL.");
  return client;
}

async function customSchemas(workspaceId: string): Promise<ExtractionSchema[]> {
  if (!db()) return [];
  await ready();
  const rows = (await sql()`
    select id, name, description, fields, extract(epoch from created_at) * 1000 as created, extract(epoch from updated_at) * 1000 as updated
    from extraction_schemas where workspace_id = ${workspaceId} order by created_at`) as Row[];
  return rows.map(toSchema);
}

/** A workspace's schemas, the built-in Auto-detect first. */
export async function listSchemas(workspaceId: string): Promise<{ activeId: string; schemas: ExtractionSchema[] }> {
  const [schemas, settings] = await Promise.all([customSchemas(workspaceId), getWorkspaceSettings(workspaceId)]);
  const activeId = schemas.some(s => s.id === settings.activeSchemaId) ? settings.activeSchemaId! : AUTO_SCHEMA_ID;
  return { activeId, schemas: [AUTO_SCHEMA, ...schemas] };
}

export async function getSchema(workspaceId: string, id: string): Promise<ExtractionSchema | undefined> {
  if (id === AUTO_SCHEMA_ID) return AUTO_SCHEMA;
  if (!db()) return undefined;
  await ready();
  const [row] = (await sql()`
    select id, name, description, fields, extract(epoch from created_at) * 1000 as created, extract(epoch from updated_at) * 1000 as updated
    from extraction_schemas where id = ${id} and workspace_id = ${workspaceId}`) as Row[];
  return row && toSchema(row);
}

/** Schema new scans use unless the device asks for another. */
export async function getActiveSchema(workspaceId: string): Promise<ExtractionSchema> {
  const { activeSchemaId } = await getWorkspaceSettings(workspaceId);
  return (activeSchemaId && (await getSchema(workspaceId, activeSchemaId))) || AUTO_SCHEMA;
}

export async function setActiveSchema(workspaceId: string, id: string): Promise<boolean> {
  if (id !== AUTO_SCHEMA_ID && !(await getSchema(workspaceId, id))) return false;
  await updateWorkspaceSettings(workspaceId, { activeSchemaId: id === AUTO_SCHEMA_ID ? null : id });
  return true;
}

export async function createSchema(workspaceId: string, input: SchemaInput): Promise<ExtractionSchema> {
  await ready();
  const [row] = (await sql()`
    insert into extraction_schemas (id, workspace_id, name, description, fields)
    values (${randomUUID().slice(0, 8)}, ${workspaceId}, ${input.name}, ${input.description}, ${JSON.stringify(input.fields)}::jsonb)
    returning id, name, description, fields, extract(epoch from created_at) * 1000 as created, extract(epoch from updated_at) * 1000 as updated`) as Row[];
  return toSchema(row);
}

export async function updateSchema(workspaceId: string, id: string, input: SchemaInput): Promise<ExtractionSchema | undefined> {
  await ready();
  const [row] = (await sql()`
    update extraction_schemas set name = ${input.name}, description = ${input.description}, fields = ${JSON.stringify(input.fields)}::jsonb, updated_at = now()
    where id = ${id} and workspace_id = ${workspaceId}
    returning id, name, description, fields, extract(epoch from created_at) * 1000 as created, extract(epoch from updated_at) * 1000 as updated`) as Row[];
  return row && toSchema(row);
}

/** Deletes a custom schema. If it was active, Auto-detect becomes active. */
export async function deleteSchema(workspaceId: string, id: string): Promise<boolean> {
  await ready();
  const rows = (await sql()`delete from extraction_schemas where id = ${id} and workspace_id = ${workspaceId} returning id`) as { id: string }[];
  if (!rows.length) return false;
  await sql()`update workspaces set active_schema_id = null where id = ${workspaceId} and active_schema_id = ${id}`;
  return true;
}
