"use client";

import Link from "next/link";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { RESET_SENT_MESSAGE, resetRedirectUrl } from "@/lib/auth/reset";
import { authButton, authCard, authError, authInput, authNotice } from "./styles";

export function ForgotPasswordForm({ linkProblem }: { linkProblem: boolean }) {
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(
    linkProblem ? "That reset link has expired or was already used. Request a new one below." : null,
  );

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || window.location.origin;
    try {
      const { error } = await createClient().auth.resetPasswordForEmail(email.trim(), { redirectTo: resetRedirectUrl(siteUrl) });
      // Rate limiting says nothing about whether the address exists, so it's safe to show.
      if (error?.status === 429) {
        setError("Too many reset requests. Wait a few minutes and try again.");
        return;
      }
      // Any other outcome gets the same message, so the form doesn't reveal who has an account.
      if (error) console.error("resetPasswordForEmail failed", error.status);
      setSent(true);
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={authCard}>
      <h1 className="text-xl font-semibold text-ink">Reset your password</h1>
      <p className="mt-1 text-sm text-muted">Enter your email and we&apos;ll send you a link to choose a new one.</p>

      {sent ? (
        <p role="status" className={`${authNotice} mt-5`}>
          {RESET_SENT_MESSAGE}
        </p>
      ) : (
        <form onSubmit={onSubmit} className="mt-5 space-y-3">
          <input
            className={authInput}
            type="email"
            required
            placeholder="Email"
            autoComplete="email"
            aria-label="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" disabled={busy} className={authButton}>
            {busy ? "Sending…" : "Send reset link"}
          </button>
        </form>
      )}

      {error && (
        <p role="alert" className={authError}>
          {error}
        </p>
      )}

      <p className="mt-5 text-sm text-muted">
        Remembered it?{" "}
        <Link href="/login" className="font-medium text-accent-text">
          Log in
        </Link>
      </p>
    </div>
  );
}
