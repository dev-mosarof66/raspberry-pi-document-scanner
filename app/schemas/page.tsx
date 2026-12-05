import type { Metadata } from "next";
import { DOCUMENT_SCHEMA } from "@/lib/gemini";

export const metadata: Metadata = { title: "Schemas · Folio" };

type Prop = { type: string; description?: string; items?: { properties: Record<string, Prop> } };

export default function SchemasPage() {
  const props = DOCUMENT_SCHEMA.properties as Record<string, Prop>;
  const required = new Set(DOCUMENT_SCHEMA.required);
  const fieldItem = props.fields.items!.properties;

  return (
    <>
      <div className="welcome-row">
        <div>
          <div className="eyebrow"><span className="live-dot" /> 1 ACTIVE SCHEMA</div>
          <h1>Schemas</h1>
          <p className="subtitle">The JSON shape every generated document must match before it is accepted.</p>
        </div>
      </div>

      <section className="screen-split">
        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>General document <span className="count-pill">default</span></h2><p>Used for every scan · defined in lib/gemini.ts</p></div></div>
          <div className="lc-table">
            <div className="lc-row schema-grid lc-head"><span>PROPERTY</span><span>TYPE</span><span>DESCRIPTION</span></div>
            {Object.entries(props).map(([name, p]) => (
              <div key={name} className="lc-row schema-grid">
                <span className="lc-job"><strong>{name}</strong><small>{required.has(name) ? "Required" : "Optional"}</small></span>
                <span><span className="lc-doc-type">{p.type === "array" ? "list of fields" : p.type}</span></span>
                <span className="schema-desc">{p.description}</span>
              </div>
            ))}
            {Object.entries(fieldItem).map(([name, p]) => (
              <div key={name} className="lc-row schema-grid schema-child">
                <span className="lc-job"><strong>fields[].{name}</strong><small>Required</small></span>
                <span><span className="lc-doc-type">{p.type}</span></span>
                <span className="schema-desc">{p.description}</span>
              </div>
            ))}
          </div>
          <p className="lc-muted">After generation, the server checks the output against this shape (Validation stage) and drops empty fields.</p>
        </div>
        <div className="panel screen-panel">
          <div className="panel-heading"><div><h2>JSON Schema</h2><p>Sent to Gemini as the response schema</p></div></div>
          <pre className="lc-pre schema-json">{JSON.stringify(DOCUMENT_SCHEMA, null, 2)}</pre>
        </div>
      </section>
    </>
  );
}
