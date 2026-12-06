import type { Metadata } from "next";
import Link from "next/link";
import "./landing.css";

export const metadata: Metadata = {
  title: "Folio · Turn paper into structured data",
  description: "Point a Raspberry Pi camera at any document. Folio reads it, pulls out the fields you define, and delivers clean data in seconds.",
};

const FEATURES = [
  { title: "Any camera, any device", body: "A Raspberry Pi with a camera module, a phone, or a folder watcher. One small agent queues captures offline and uploads when it can.", icon: "camera" },
  { title: "Your fields, every time", body: "Define a schema once: invoice number, total, due date. Folio fills in exactly those fields and flags anything it couldn't find.", icon: "schema" },
  { title: "Reads real-world paper", body: "Choose Gemini or LlamaParse for text extraction. Handwriting, tables, receipts and non-Latin scripts such as Bengali all work.", icon: "text" },
  { title: "Live as it happens", body: "Watch each scan move from upload to validated document in real time, with a notification the moment it's ready or needs a retry.", icon: "pulse" },
  { title: "Export anywhere", body: "Download a print-ready PDF with the original scan attached, or JSON for your own systems. Every document has a stable ID.", icon: "export" },
  { title: "Delivered to your inbox", body: "Finished documents are emailed to your team automatically, so the data lands where work already happens.", icon: "mail" },
];

const STEPS = [
  { n: "01", title: "Capture", body: "Press the button on your Pi, or drop a photo in. The original image is stored safely for review." },
  { n: "02", title: "Extract", body: "The page is transcribed, then structured against the schema you chose, then validated." },
  { n: "03", title: "Use it", body: "Search it in the dashboard, export it as PDF or JSON, and get it in your inbox." },
];

const FAQ = [
  { q: "What hardware do I need?", a: "Any Raspberry Pi with a camera module works, and the agent also runs on a regular computer with a camera or a watched folder. You can upload from the browser too." },
  { q: "Which documents can it read?", a: "Invoices, receipts, ID cards, letters, forms and handwritten notes. Auto-detect handles a mix of document types; schemas give you consistent fields for one type." },
  { q: "Can I define my own fields?", a: "Yes. Build a schema in the editor or paste standard JSON Schema. Each field has a type (text, number, date, yes/no, list), instructions for the model, and a required flag." },
  { q: "What languages are supported?", a: "Extraction works across many languages and scripts, including Bengali. PDF exports keep the original script intact." },
  { q: "How much does it cost?", a: "Folio is free while in early access. Paid plans for teams and higher volumes will come later, and early users will hear first." },
];

function FeatureIcon({ name }: { name: string }) {
  const p = { width: 20, height: 20, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  switch (name) {
    case "camera": return <svg {...p}><path d="M14 5h-4L8 7H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3z" /><circle cx="12" cy="13" r="3" /></svg>;
    case "schema": return <svg {...p}><path d="M4 21v-7m0-4V3m8 18v-9m0-4V3m8 18v-5m0-4V3M2 14h4m4-6h4m4 8h4" /></svg>;
    case "text": return <svg {...p}><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><path d="M14 2v6h6M8 13h8M8 17h6" /></svg>;
    case "pulse": return <svg {...p}><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>;
    case "export": return <svg {...p}><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3" /></svg>;
    default: return <svg {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>;
  }
}

function Brand() {
  return <span className="brand lp-brand"><span className="brand-mark"><span /><span /><span /><span /></span><span className="brand-name">folio<span className="brand-dot">.</span></span></span>;
}

/** A static, animated picture of a scan moving through the pipeline. Decorative only. */
function HeroVisual() {
  const stages = ["Image received", "Stored", "Text extraction", "Document generation", "Validation", "Completed"];
  const fields = [["Merchant", "Greenleaf Cafe"], ["Date", "2026-12-05"], ["Total", "16.54"], ["Items", "Cappuccino ×2, Croissant, Orange juice"]];
  return (
    <div className="lp-visual" aria-hidden="true">
      <div className="lp-window">
        <div className="lp-window-bar"><i /><i /><i /><span>Live capture</span><em><b /> Live</em></div>
        <div className="lp-window-body">
          <div className="lp-paper">
            <strong>GREENLEAF CAFE</strong>
            <span>12 Market Street</span>
            <span className="lp-gap">Cappuccino x2 <b>8.00</b></span>
            <span>Croissant x1 <b>3.50</b></span>
            <span>Orange juice x1 <b>4.25</b></span>
            <span className="lp-gap lp-total">TOTAL <b>16.54</b></span>
            <div className="lp-scanline" />
          </div>
          <ol className="lp-stages">
            {stages.map((s, i) => <li key={s} style={{ animationDelay: `${i * 0.55}s` }}><i />{s}</li>)}
          </ol>
        </div>
        <div className="lp-result">
          <div className="lp-result-head"><span className="lp-tag">Receipt</span><strong>Greenleaf Cafe Receipt</strong><span className="lp-ok">Validated</span></div>
          <dl>{fields.map(([k, v], i) => <div key={k} style={{ animationDelay: `${i * 0.12}s` }}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
        </div>
      </div>
    </div>
  );
}

export default function LandingPage() {
  return (
    <div className="lp">
      <header className="lp-nav">
        <div className="lp-wrap lp-nav-inner">
          <Link href="/" aria-label="Folio home"><Brand /></Link>
          <nav aria-label="Sections">
            <a href="#features">Features</a>
            <a href="#how">How it works</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
          </nav>
          <div className="lp-nav-cta">
            <Link className="lp-link" href="/login">Sign in</Link>
            <Link className="lp-btn" href="/login">Start free</Link>
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap lp-hero-grid">
            <div className="lp-hero-copy">
              <span className="lp-eyebrow"><b /> Early access · free while in beta</span>
              <h1>Turn paper into <span>structured data</span> the moment it&apos;s scanned.</h1>
              <p>Point a Raspberry Pi camera at any document. Folio reads it, pulls out exactly the fields you define, and delivers clean, validated data in seconds.</p>
              <div className="lp-hero-cta">
                <Link className="lp-btn lp-btn-lg" href="/login">Start free <span aria-hidden="true">→</span></Link>
                <a className="lp-btn-ghost lp-btn-lg" href="#how">See how it works</a>
              </div>
              <ul className="lp-checks">
                <li>No credit card</li>
                <li>Works with any camera</li>
                <li>PDF and JSON export</li>
              </ul>
            </div>
            <HeroVisual />
          </div>
        </section>

        <section id="features" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-head">
              <span className="lp-kicker">Features</span>
              <h2>Everything between the paper and your systems</h2>
              <p>Capture, extraction, validation and delivery in one place, built for teams that still handle real documents.</p>
            </div>
            <div className="lp-features">
              {FEATURES.map(f => (
                <article key={f.title} className="lp-feature">
                  <span className="lp-feature-icon"><FeatureIcon name={f.icon} /></span>
                  <h3>{f.title}</h3>
                  <p>{f.body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="how" className="lp-section lp-alt">
          <div className="lp-wrap">
            <div className="lp-head">
              <span className="lp-kicker">How it works</span>
              <h2>From capture to clean data in three steps</h2>
            </div>
            <ol className="lp-steps">
              {STEPS.map(s => (
                <li key={s.n}><span className="lp-step-n">{s.n}</span><h3>{s.title}</h3><p>{s.body}</p></li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap lp-split">
            <div className="lp-split-copy">
              <span className="lp-kicker">Custom schemas</span>
              <h2>Tell Folio what matters. Get the same fields every time.</h2>
              <p>Describe a document type once with typed fields and plain-language instructions. Folio fills them in, checks the types, and tells you which required fields were missing, instead of guessing.</p>
              <ul className="lp-list">
                <li>Start from Invoice, Receipt or ID card templates</li>
                <li>Edit as a form or paste standard JSON Schema</li>
                <li>Devices can request a schema per scan</li>
              </ul>
            </div>
            <pre className="lp-code" aria-label="Example schema">{`{
  "title": "Invoice",
  "type": "object",
  "properties": {
    "invoice_number": { "type": "string" },
    "invoice_date":   { "type": "string", "format": "date" },
    "supplier":       { "type": "string" },
    "total":          { "type": "number" },
    "line_items":     { "type": "array",
                        "items": { "type": "string" } }
  },
  "required": ["invoice_number", "total"]
}`}</pre>
          </div>
        </section>

        <section className="lp-section lp-alt">
          <div className="lp-wrap lp-split lp-split-rev">
            <pre className="lp-code lp-term" aria-label="Raspberry Pi setup">{`$ FOLIO_SERVER=https://your-folio \\
  FOLIO_TRIGGER=button \\
  python3 scanner_agent.py

capture-0001.jpg: JOB-5F332AA3 → /live-capture
capture-0002.jpg: JOB-60951D57 → /live-capture`}</pre>
            <div className="lp-split-copy">
              <span className="lp-kicker">Raspberry Pi agent</span>
              <h2>Built for the scanner on the shelf</h2>
              <p>A single Python file with no extra packages. Trigger captures with a GPIO button, a key press, a timer, or a watched folder. If the network drops, scans wait in a queue and upload when it&apos;s back.</p>
              <ul className="lp-list">
                <li>Runs as a systemd service</li>
                <li>Offline queue with automatic retry</li>
                <li>Picamera2 or rpicam-still</li>
              </ul>
            </div>
          </div>
        </section>

        <section id="pricing" className="lp-section">
          <div className="lp-wrap">
            <div className="lp-head">
              <span className="lp-kicker">Pricing</span>
              <h2>Free while in early access</h2>
              <p>Use every feature at no cost while Folio is in beta. Paid plans will come later, and early users will hear first.</p>
            </div>
            <div className="lp-plans">
              <article className="lp-plan lp-plan-main">
                <span className="lp-plan-badge">Available now</span>
                <h3>Early access</h3>
                <p className="lp-price">Free <span>during beta</span></p>
                <ul className="lp-list">
                  <li>Unlimited devices</li>
                  <li>Custom schemas and templates</li>
                  <li>Gemini and LlamaParse extraction</li>
                  <li>PDF and JSON export</li>
                  <li>Email delivery and live notifications</li>
                </ul>
                <Link className="lp-btn lp-btn-block" href="/login">Start free</Link>
              </article>
              <article className="lp-plan">
                <span className="lp-plan-badge lp-muted-badge">Coming later</span>
                <h3>Teams</h3>
                <p className="lp-price lp-price-soft">Plans for teams <span>and higher volumes</span></p>
                <ul className="lp-list">
                  <li>Shared workspaces and roles</li>
                  <li>Higher monthly scan volumes</li>
                  <li>Priority processing</li>
                </ul>
                <span className="lp-btn-ghost lp-btn-block lp-disabled" aria-disabled="true">Not available yet</span>
              </article>
            </div>
          </div>
        </section>

        <section id="faq" className="lp-section lp-alt">
          <div className="lp-wrap lp-faq-wrap">
            <div className="lp-head"><span className="lp-kicker">FAQ</span><h2>Questions, answered</h2></div>
            <div className="lp-faq">
              {FAQ.map(f => (
                <details key={f.q}>
                  <summary>{f.q}</summary>
                  <p>{f.a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section">
          <div className="lp-wrap">
            <div className="lp-cta">
              <h2>Your next scan could already be data.</h2>
              <p>Sign in with your email to create a workspace. It takes under a minute.</p>
              <Link className="lp-btn lp-btn-lg lp-btn-light" href="/login">Start free <span aria-hidden="true">→</span></Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <Brand />
          <nav aria-label="Footer">
            <a href="#features">Features</a>
            <a href="#pricing">Pricing</a>
            <a href="#faq">FAQ</a>
            <Link href="/login">Sign in</Link>
          </nav>
          <span>© 2026 Folio</span>
        </div>
      </footer>
    </div>
  );
}
