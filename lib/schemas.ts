// Extraction schemas: shared types, validation and JSON Schema generation.
// Imported by both server code and the browser, so nothing here may touch
// secrets or Node-only APIs.

export const FIELD_TYPES = [
  { id: "string", label: "Text" },
  { id: "number", label: "Number" },
  { id: "date", label: "Date" },
  { id: "boolean", label: "Yes / No" },
  { id: "list", label: "List of text" },
] as const;

export type FieldType = (typeof FIELD_TYPES)[number]["id"];

export type SchemaField = {
  /** JSON key, e.g. invoice_number. */
  key: string;
  /** Name shown in the dashboard, e.g. Invoice number. */
  label: string;
  type: FieldType;
  /** Tells the model what to look for. */
  description: string;
  required: boolean;
};

export type ExtractionSchema = {
  id: string;
  name: string;
  description: string;
  fields: SchemaField[];
  createdAt: number;
  updatedAt: number;
};

/** Built-in schema: the model decides the document type and which fields to pull out. */
export const AUTO_SCHEMA_ID = "auto";

export const AUTO_SCHEMA: ExtractionSchema = {
  id: AUTO_SCHEMA_ID,
  name: "Auto-detect",
  description: "Gemini identifies the document type and picks the key fields itself.",
  fields: [],
  createdAt: 0,
  updatedAt: 0,
};

export const MAX_FIELDS = 40;

/** Turn a label into a JSON key: "Invoice number" → "invoice_number". */
export function toFieldKey(label: string) {
  return label.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 48);
}

export type SchemaInput = Pick<ExtractionSchema, "name" | "description" | "fields">;

const VALID_KEY = /^[A-Za-z_][A-Za-z0-9_]{0,47}$/;

/** "invoiceNumber" / "invoice_number" → "Invoice number" */
function keyToLabel(key: string) {
  const words = key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").trim().toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/**
 * A schema as standard JSON Schema, the format the JSON editor shows. The
 * field name goes in `title` and the instructions in `description`, so it
 * can be pasted into other extraction tools and back.
 */
export function toEditableJson(s: SchemaInput) {
  const property = (f: SchemaField) => {
    const base = { title: f.label, ...(f.description ? { description: f.description } : {}) };
    switch (f.type) {
      case "number": return { type: "number", ...base };
      case "boolean": return { type: "boolean", ...base };
      case "date": return { type: "string", format: "date", ...base };
      case "list": return { type: "array", items: { type: "string" }, ...base };
      default: return { type: "string", ...base };
    }
  };
  return {
    title: s.name,
    description: s.description,
    type: "object",
    properties: Object.fromEntries(s.fields.map(f => [f.key || toFieldKey(f.label), property(f)])),
    required: s.fields.filter(f => f.required).map(f => f.key || toFieldKey(f.label)),
  };
}

function typeFromJsonSchema(p: Record<string, unknown>): FieldType {
  const t = Array.isArray(p.type) ? p.type.find(x => x !== "null") : p.type;
  if (t === "number" || t === "integer") return "number";
  if (t === "boolean") return "boolean";
  if (t === "array") return "list";
  if (t === "string" && (p.format === "date" || p.format === "date-time")) return "date";
  return "string";
}

/**
 * Read what the user typed in the JSON editor: JSON Schema (as shown by
 * toEditableJson) or this app's own { name, description, fields } shape.
 */
export function parseEditableJson(text: string): ReturnType<typeof parseSchemaInput> {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (err) {
    return { ok: false, error: `Invalid JSON: ${err instanceof Error ? err.message : "could not parse"}` };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "The schema must be a JSON object." };
  const o = raw as Record<string, unknown>;
  if (Array.isArray(o.fields)) return parseSchemaInput(o);
  if (!o.properties || typeof o.properties !== "object" || Array.isArray(o.properties)) {
    return { ok: false, error: 'Add a "properties" object with one entry per field.' };
  }
  const required = new Set(Array.isArray(o.required) ? o.required.filter((r): r is string => typeof r === "string") : []);
  const fields = Object.entries(o.properties as Record<string, unknown>).map(([key, value]) => {
    const p = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    return {
      key,
      label: typeof p.title === "string" && p.title.trim() ? p.title : keyToLabel(key),
      type: typeFromJsonSchema(p),
      description: typeof p.description === "string" ? p.description : "",
      required: required.has(key),
    };
  });
  const name = typeof o.title === "string" ? o.title : typeof o.name === "string" ? o.name : "";
  return parseSchemaInput({ name, description: typeof o.description === "string" ? o.description : "", fields });
}

/**
 * Check a schema sent by the browser. Returns a clean copy, or an error
 * message suitable to show to the user.
 */
export function parseSchemaInput(raw: unknown): { ok: true; value: SchemaInput } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Send the schema as a JSON object." };
  const o = raw as Record<string, unknown>;
  const name = typeof o.name === "string" ? o.name.trim().slice(0, 60) : "";
  if (!name) return { ok: false, error: "Give the schema a name." };
  const description = typeof o.description === "string" ? o.description.trim().slice(0, 500) : "";
  if (!Array.isArray(o.fields) || o.fields.length === 0) return { ok: false, error: "Add at least one field." };
  if (o.fields.length > MAX_FIELDS) return { ok: false, error: `A schema can have at most ${MAX_FIELDS} fields.` };

  const types = new Set<string>(FIELD_TYPES.map(t => t.id));
  const fields: SchemaField[] = [];
  const keys = new Set<string>();
  for (const [i, f] of o.fields.entries()) {
    const field = (f ?? {}) as Record<string, unknown>;
    const label = typeof field.label === "string" ? field.label.trim().slice(0, 60) : "";
    if (!label) return { ok: false, error: `Field ${i + 1} needs a name.` };
    const given = typeof field.key === "string" ? field.key.trim() : "";
    // Keep a valid key as written (e.g. invoiceNumber); otherwise derive one from the name.
    const key = VALID_KEY.test(given) ? given : toFieldKey(given || label);
    if (!key) return { ok: false, error: `"${label}" needs letters or numbers in its name.` };
    if (keys.has(key)) return { ok: false, error: `Two fields share the key "${key}". Rename one of them.` };
    keys.add(key);
    const type = typeof field.type === "string" && types.has(field.type) ? (field.type as FieldType) : "string";
    const description = typeof field.description === "string" ? field.description.trim().slice(0, 300) : "";
    fields.push({ key, label, type, description, required: field.required === true });
  }
  return { ok: true, value: { name, description, fields } };
}

function fieldJsonSchema(f: SchemaField) {
  const description = [f.label, f.description].filter(Boolean).join(": ");
  switch (f.type) {
    case "number": return { type: ["number", "null"], description };
    case "boolean": return { type: ["boolean", "null"], description };
    case "date": return { type: ["string", "null"], description: `${description} (ISO 8601 date, YYYY-MM-DD)` };
    case "list": return { type: ["array", "null"], items: { type: "string" }, description };
    default: return { type: ["string", "null"], description };
  }
}

/** The JSON Schema sent to Gemini for a custom schema. Values not in the document come back as null. */
export function toJsonSchema(schema: ExtractionSchema) {
  return {
    type: "object",
    properties: {
      title: { type: "string", description: "Short human-readable title for the document" },
      language: { type: "string", description: "Main language of the document, e.g. English" },
      summary: { type: "string", description: "One or two sentence summary of the document" },
      data: {
        type: "object",
        description: `Fields to extract for a ${schema.name}`,
        properties: Object.fromEntries(schema.fields.map(f => [f.key, fieldJsonSchema(f)])),
        required: schema.fields.map(f => f.key),
      },
    },
    required: ["title", "language", "summary", "data"],
  };
}

/** Display text for one extracted value, or null when it is empty. */
export function formatValue(type: FieldType, value: unknown): string | null {
  if (value === null || value === undefined) return null;
  if (type === "boolean") return typeof value === "boolean" ? (value ? "Yes" : "No") : null;
  if (Array.isArray(value)) {
    const items = value.map(v => String(v).trim()).filter(Boolean);
    return items.length ? items.join(", ") : null;
  }
  const text = String(value).trim();
  return text || null;
}

/** Starting points offered when creating a schema. */
export const SCHEMA_TEMPLATES: SchemaInput[] = [
  {
    name: "Invoice",
    description: "Supplier invoices and bills",
    fields: [
      { key: "invoice_number", label: "Invoice number", type: "string", description: "Invoice or bill reference", required: true },
      { key: "invoice_date", label: "Invoice date", type: "date", description: "Date the invoice was issued", required: true },
      { key: "due_date", label: "Due date", type: "date", description: "Payment due date", required: false },
      { key: "supplier", label: "Supplier", type: "string", description: "Company that issued the invoice", required: true },
      { key: "customer", label: "Customer", type: "string", description: "Who the invoice is addressed to", required: false },
      { key: "currency", label: "Currency", type: "string", description: "Three-letter currency code, e.g. USD", required: false },
      { key: "subtotal", label: "Subtotal", type: "number", description: "Amount before tax", required: false },
      { key: "tax", label: "Tax", type: "number", description: "Total tax amount", required: false },
      { key: "total", label: "Total", type: "number", description: "Amount to pay including tax", required: true },
      { key: "line_items", label: "Line items", type: "list", description: "Each line as 'description × quantity = amount'", required: false },
    ],
  },
  {
    name: "Receipt",
    description: "Shop and restaurant receipts",
    fields: [
      { key: "merchant", label: "Merchant", type: "string", description: "Shop or restaurant name", required: true },
      { key: "date", label: "Date", type: "date", description: "Purchase date", required: true },
      { key: "total", label: "Total", type: "number", description: "Amount paid", required: true },
      { key: "payment_method", label: "Payment method", type: "string", description: "Cash, card, etc.", required: false },
      { key: "items", label: "Items", type: "list", description: "Items bought", required: false },
    ],
  },
  {
    name: "ID card",
    description: "National ID cards, passports and licences",
    fields: [
      { key: "full_name", label: "Full name", type: "string", description: "Holder's full name", required: true },
      { key: "document_number", label: "Document number", type: "string", description: "ID, passport or licence number", required: true },
      { key: "date_of_birth", label: "Date of birth", type: "date", description: "Holder's date of birth", required: false },
      { key: "expiry_date", label: "Expiry date", type: "date", description: "Date the document expires", required: false },
      { key: "issuing_country", label: "Issuing country", type: "string", description: "Country that issued it", required: false },
    ],
  },
];
