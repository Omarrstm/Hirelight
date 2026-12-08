import { Suspense } from "react";
import { connection } from "next/server";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { AppHeader } from "@/components/app-header";
import { ProfileEditor } from "@/components/profile/profile-editor";
import { loadProfileForm } from "./load";

export default function ProfilePage() {
  return (
    <Suspense fallback={<main className="flex-1 p-6 text-muted">Loading…</main>}>
      <ProfileContent />
    </Suspense>
  );
}

async function ProfileContent() {
  await connection(); // per-user data: render at request time
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const loaded = await loadProfileForm(supabase);
  if (!loaded) redirect("/login");

  const firstName =
    (loaded.values.full_name || (user.user_metadata?.full_name as string | undefined) || "").trim().split(/\s+/)[0] || null;

  return (
    <main className="box-border flex-1 px-4 pb-14 pt-5 sm:px-7">
      <div className="mx-auto flex max-w-[1320px] flex-col gap-7">
        <AppHeader active="profile" initial={(firstName ?? user.email ?? "?").charAt(0).toUpperCase()} userId={user.id} />
        <ProfileEditor initial={loaded.values} initialCvPath={loaded.cvPath} firstName={firstName} />
      </div>
    </main>
  );
}
