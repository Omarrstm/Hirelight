import { Suspense } from "react";
import Link from "next/link";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { ResetPasswordForm } from "@/components/auth/reset-password-form";
import { authCard } from "@/components/auth/styles";
import { ThemeToggle } from "@/components/theme-toggle";

// Reached from the recovery email via /auth/callback?next=/reset-password, which signs the
// user in with the link's code. Without that session there's nothing to reset.
export default function ResetPasswordPage() {
  return (
    <main className="relative flex flex-1 items-center justify-center p-6">
      <div className="absolute right-4 top-4">
        <ThemeToggle />
      </div>
      <Suspense fallback={<div className={`${authCard} text-sm text-muted`}>Loading…</div>}>
        <Content />
      </Suspense>
    </main>
  );
}

async function Content() {
  await connection(); // per-user: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return (
      <div className={authCard}>
        <h1 className="text-xl font-semibold text-ink">Reset link needed</h1>
        <p className="mt-2 text-sm text-muted">
          Open the link from your password-reset email to choose a new password. Links expire after an hour and work once.
        </p>
        <Link
          href="/forgot-password"
          className="mt-5 block w-full rounded-lg bg-accent px-3 py-2 text-center font-semibold text-white hover:opacity-90"
        >
          Send a new link
        </Link>
      </div>
    );
  }
  return <ResetPasswordForm email={user.email ?? null} />;
}
