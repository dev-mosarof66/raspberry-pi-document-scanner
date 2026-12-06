import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Folio" };

export default function LoginPage() {
  return (
    <main className="login-page">
      <div className="login-card">
        <div className="brand login-brand"><span className="brand-mark"><span /><span /><span /><span /></span><span className="brand-name">folio<span className="brand-dot">.</span></span></div>
        {/* The form reads ?next= from the URL, which is only known at request time. */}
        <Suspense fallback={<p className="login-muted">Loading…</p>}>
          <LoginForm />
        </Suspense>
      </div>
      <p className="login-foot">Scanned documents are emailed to the address you sign in with. You can change that in Settings.</p>
    </main>
  );
}
