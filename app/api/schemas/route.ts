import { connection } from "next/server";
import { createSchema, listSchemas } from "@/lib/schema-store";
import { parseSchemaInput } from "@/lib/schemas";
import { requireUser } from "@/lib/auth";

/** GET → { activeId, schemas } with the built-in Auto-detect first. */
export async function GET() {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  return Response.json(await listSchemas(user.workspaceId));
}

/** POST { name, description, fields } → 201 { schema } */
export async function POST(request: Request) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const parsed = parseSchemaInput(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  return Response.json({ schema: await createSchema(user.workspaceId, parsed.value) }, { status: 201 });
}
