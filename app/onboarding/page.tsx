import type { Metadata } from "next";
import { Onboarding } from "./onboarding";

export const metadata: Metadata = { title: "Set up your workspace · Folio" };

export default function OnboardingPage() {
  return (
    <main className="login-page">
      <div className="login-card onboarding-card">
        <div className="brand login-brand"><span className="brand-mark"><span /><span /><span /><span /></span><span className="brand-name">folio<span className="brand-dot">.</span></span></div>
        <Onboarding />
      </div>
    </main>
  );
}
