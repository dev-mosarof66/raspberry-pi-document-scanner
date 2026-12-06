import { connection } from "next/server";
import { deleteSchema, getSchema, updateSchema } from "@/lib/schema-store";
import { AUTO_SCHEMA_ID, parseSchemaInput } from "@/lib/schemas";
import { requireUser } from "@/lib/auth";

const builtIn = () => Response.json({ error: "Auto-detect is built in and can't be changed." }, { status: 409 });

export async function GET(_request: Request, ctx: RouteContext<"/api/schemas/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  await connection();
  const schema = await getSchema(user.workspaceId, (await ctx.params).id);
  return schema ? Response.json({ schema }) : Response.json({ error: "Schema not found." }, { status: 404 });
}

/** PUT { name, description, fields } → { schema } */
export async function PUT(request: Request, ctx: RouteContext<"/api/schemas/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (id === AUTO_SCHEMA_ID) return builtIn();
  const parsed = parseSchemaInput(await request.json().catch(() => null));
  if (!parsed.ok) return Response.json({ error: parsed.error }, { status: 400 });
  const schema = await updateSchema(user.workspaceId, id, parsed.value);
  return schema ? Response.json({ schema }) : Response.json({ error: "Schema not found." }, { status: 404 });
}

/** DELETE → 204. If the schema was active, Auto-detect becomes active. */
export async function DELETE(_request: Request, ctx: RouteContext<"/api/schemas/[id]">) {
  const user = await requireUser();
  if (user instanceof Response) return user;
  const { id } = await ctx.params;
  if (id === AUTO_SCHEMA_ID) return builtIn();
  return (await deleteSchema(user.workspaceId, id)) ? new Response(null, { status: 204 }) : Response.json({ error: "Schema not found." }, { status: 404 });
}
