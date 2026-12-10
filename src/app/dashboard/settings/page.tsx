import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { ExtensionTokens } from "@/components/settings/extension-tokens";
import { listExtensionTokens } from "./load";

export default function SettingsPage() {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <SettingsContent />
    </Suspense>
  );
}

async function SettingsContent() {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, loaded] = await Promise.all([
    supabase.from("profiles").select("full_name").maybeSingle(),
    listExtensionTokens(supabase, user.id),
  ]);
  const initial = ((profile?.full_name as string | null)?.trim() || user.email || "?").charAt(0).toUpperCase();

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="settings" initial={initial} userId={user.id} />
        <h1 className="font-display text-3xl font-bold tracking-tight text-ink">Settings</h1>
        {loaded ? (
          <ExtensionTokens initial={loaded.tokens} serverNow={loaded.loadedAt} />
        ) : (
          <p role="alert" className="rounded-2xl bg-danger-bg px-4 py-3 text-sm font-medium text-danger-fg">
            We couldn&apos;t load your settings. Refresh the page to try again.
          </p>
        )}
      </div>
    </main>
  );
}
