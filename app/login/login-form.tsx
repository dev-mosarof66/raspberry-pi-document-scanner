"use client";

import { useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Icon } from "../_components/icon";

/** Only same-site paths, so ?next= can't send someone to another website after sign-in. */
function safeNext(raw: string | null) {
  return raw && raw.startsWith("/") && !raw.startsWith("//") && !raw.startsWith("/login") && raw !== "/" ? raw : "/dashboard";
}

async function post(url: string, body: unknown) {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Something went wrong (HTTP ${res.status})`);
  return data;
}

export function LoginForm() {
  const next = safeNext(useSearchParams().get("next"));
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const codeInput = useRef<HTMLInputElement>(null);

  // Already signed in? Skip the form.
  useEffect(() => {
    fetch("/api/auth/me", { cache: "no-store" }).then(res => { if (res.ok) window.location.replace(next); }).catch(() => {});
  }, [next]);

  useEffect(() => { if (step === "code") codeInput.current?.focus(); }, [step]);

  async function sendCode(e?: React.FormEvent) {
    e?.preventDefault();
    setBusy(true);
    setError("");
    setInfo("");
    try {
      await post("/api/auth/request-code", { email });
      setStep("code");
      setCode("");
      setInfo(`We sent a 6-digit code to ${email.trim().toLowerCase()}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "The code couldn't be sent.");
    } finally {
      setBusy(false);
    }
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await post("/api/auth/verify", { email, code });
      window.location.replace(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
      setBusy(false);
    }
  }

  return step === "email" ? (
    <form className="login-form" onSubmit={sendCode}>
      <h1>Sign in</h1>
      <p className="login-muted">Enter your email and we&apos;ll send you a code. New here? The same step creates your account.</p>
      <label>Email
        <input type="email" autoComplete="email" inputMode="email" autoFocus required placeholder="you@example.com" value={email} onChange={e => setEmail(e.target.value)} />
      </label>
      {error && <p className="login-error"><Icon name="alert" size={13} /> {error}</p>}
      <button className="primary-button login-submit" type="submit" disabled={busy || !email.trim()}>{busy ? "Sending…" : "Send code"}</button>
    </form>
  ) : (
    <form className="login-form" onSubmit={verify}>
      <h1>Check your email</h1>
      {info && <p className="login-muted">{info} It expires in 10 minutes.</p>}
      <label>Sign-in code
        <input ref={codeInput} className="login-code" inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required placeholder="000000" value={code} onChange={e => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))} />
      </label>
      {error && <p className="login-error"><Icon name="alert" size={13} /> {error}</p>}
      <button className="primary-button login-submit" type="submit" disabled={busy || code.length !== 6}>{busy ? "Signing in…" : "Sign in"}</button>
      <div className="login-links">
        <button type="button" className="text-action" disabled={busy} onClick={() => { setStep("email"); setError(""); }}>Use a different email</button>
        <button type="button" className="text-action" disabled={busy} onClick={() => void sendCode()}>Send a new code</button>
      </div>
    </form>
  );
}
