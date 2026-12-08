"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { MIN_PASSWORD } from "@/lib/auth/reset";
import { authButton, authCard, authError, authInput } from "./styles";

/** Shown to a user signed in through the recovery link: choose a new password. */
export function ResetPasswordForm({ email }: { email: string | null }) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < MIN_PASSWORD) return setError(`Use at least ${MIN_PASSWORD} characters.`);
    if (password !== confirm) return setError("The two passwords don't match.");
    setBusy(true);
    try {
      const { error } = await createClient().auth.updateUser({ password });
      if (error) {
        setError(error.message);
        return;
      }
      router.push("/dashboard");
      router.refresh();
    } catch {
      setError("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={authCard}>
      <h1 className="text-xl font-semibold text-ink">Choose a new password</h1>
      <p className="mt-1 text-sm text-muted">
        {email ? (
          <>
            For <span className="font-medium text-ink">{email}</span>.
          </>
        ) : (
          "For your Hirelight account."
        )}
      </p>

      <form onSubmit={onSubmit} className="mt-5 space-y-3">
        {/* lets password managers attach the new password to the right account */}
        {email && <input type="hidden" name="username" autoComplete="username" value={email} readOnly />}
        <input
          className={authInput}
          type="password"
          required
          minLength={MIN_PASSWORD}
          placeholder={`New password (${MIN_PASSWORD}+ characters)`}
          aria-label="New password"
          autoComplete="new-password"
          autoFocus
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <input
          className={authInput}
          type="password"
          required
          minLength={MIN_PASSWORD}
          placeholder="Repeat new password"
          aria-label="Repeat new password"
          autoComplete="new-password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
        <button type="submit" disabled={busy} className={authButton}>
          {busy ? "Saving…" : "Save new password"}
        </button>
      </form>

      {error && (
        <p role="alert" className={authError}>
          {error}
        </p>
      )}
    </div>
  );
}
