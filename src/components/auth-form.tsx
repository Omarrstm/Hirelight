"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { safeNext, withNext } from "@/lib/auth/next";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const router = useRouter();
  // ?next=/connect-extension?… brings the user back where they started (same-site paths only)
  const next = safeNext(useSearchParams().get("next"));
  const goToDashboard = () => {
    router.push(next ?? "/dashboard");
    router.refresh();
  };
  const isSignup = mode === "signup";
  const siteUrl = () => process.env.NEXT_PUBLIC_SITE_URL || window.location.origin;
  const callbackUrl = () => `${siteUrl()}/auth/callback${next ? `?next=${encodeURIComponent(next)}` : ""}`;

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    const supabase = createClient();

    if (isSignup) {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: callbackUrl(),
        },
      });
      if (error) setError(error.message);
      else if (data.session) goToDashboard();
      else setNotice("Check your email to confirm your account, then log in.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) setError(error.message);
      else goToDashboard();
    }
    setBusy(false);
  }

  async function google() {
    setError(null);
    const { error } = await createClient().auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: callbackUrl() },
    });
    if (error) setError(error.message);
  }

  const input =
    "w-full rounded-lg border border-line bg-sunken px-3 py-2 text-ink placeholder:text-muted focus:outline-2 focus:outline-accent";

  return (
    <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-sm">
      <h1 className="text-xl font-semibold text-ink">
        {isSignup ? "Create your account" : "Welcome back"}
      </h1>
      <p className="mt-1 text-sm text-muted">
        {isSignup ? "Start tailoring applications in minutes." : "Log in to Hirelight."}
      </p>

      <button
        type="button"
        onClick={google}
        className="mt-5 w-full rounded-lg border border-line bg-surface px-3 py-2 font-medium text-ink hover:bg-tint"
      >
        Continue with Google
      </button>

      <div className="my-4 flex items-center gap-3 text-xs text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>

      <form onSubmit={onSubmit} className="space-y-3">
        {isSignup && (
          <input
            className={input}
            placeholder="Full name"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
        )}
        <input
          className={input}
          type="email"
          required
          placeholder="Email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <input
          className={input}
          type="password"
          required
          minLength={8}
          placeholder="Password (8+ characters)"
          autoComplete={isSignup ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        {!isSignup && (
          <div className="-mt-1 text-right">
            <Link href="/forgot-password" className="text-sm font-medium text-accent-text">
              Forgot password?
            </Link>
          </div>
        )}
        <button
          type="submit"
          disabled={busy}
          className="w-full rounded-lg bg-accent px-3 py-2 font-semibold text-white hover:opacity-90 disabled:opacity-60"
        >
          {busy ? "…" : isSignup ? "Sign up" : "Log in"}
        </button>
      </form>

      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      {notice && <p role="status" className="mt-3 text-sm text-tint-fg">{notice}</p>}

      <p className="mt-5 text-sm text-muted">
        {isSignup ? "Already have an account?" : "New here?"}{" "}
        <Link href={withNext(isSignup ? "/login" : "/signup", next)} className="font-medium text-accent-text">
          {isSignup ? "Log in" : "Sign up"}
        </Link>
      </p>
    </div>
  );
}
