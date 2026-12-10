import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ThemeToggle } from "@/components/theme-toggle";
import { ReminderBell } from "@/components/reminders/reminder-bell";
import { TimezoneSync } from "@/components/reminders/timezone-sync";
import { loadReminders, loadSavedTimeZone } from "@/lib/reminders/load";

/** Loads the bell's items in its own Suspense boundary so the header never waits on it. */
async function Reminders({ userId }: { userId: string }) {
  const supabase = await createClient();
  const saved = await loadSavedTimeZone(supabase, userId);
  const items = await loadReminders(supabase, userId, saved);
  return (
    <>
      <TimezoneSync saved={saved} />
      <ReminderBell items={items} />
    </>
  );
}

const bellPlaceholder = <span aria-hidden="true" className="block h-11 w-11 rounded-xl border border-line bg-surface" />;

async function signOut() {
  "use server";
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect("/login");
}

const NAV = [
  { id: "profile", label: "Profile", href: "/dashboard/profile" },
  { id: "match", label: "Job match", href: "/dashboard/match" },
  { id: "letter", label: "Cover letter", href: "/dashboard/letter" },
  { id: "tracker", label: "Tracker", href: "/dashboard/tracker" },
  { id: "settings", label: "Settings", href: "/dashboard/settings" },
] as const;

export function AppHeader({ active, initial, userId }: { active: (typeof NAV)[number]["id"]; initial: string; userId: string }) {
  return (
    <header className="flex flex-wrap items-center gap-x-5 gap-y-3 rounded-[20px] bg-surface py-3 pl-5 pr-3.5 shadow-bar">
      <Link href="/dashboard/profile" className="flex items-center gap-2.5 font-display text-[22px] font-extrabold tracking-[-0.5px] text-ink">
        <svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
          <circle cx="15" cy="15" r="14" className="fill-deep" />
          <circle cx="15" cy="15" r="6.5" fill="#FFB547" />
          <circle cx="15" cy="15" r="10" fill="none" stroke="#FFB547" strokeOpacity="0.35" strokeWidth="1.5" />
        </svg>
        Hirelight
      </Link>
      <nav aria-label="Main" className="flex flex-wrap gap-1 text-sm font-medium">
        {NAV.map((item) => (
          <Link
            key={item.id}
            href={item.href}
            aria-current={item.id === active ? "page" : undefined}
            className={
              item.id === active
                ? "rounded-xl bg-tint px-4 py-3 font-semibold text-tint-fg"
                : "rounded-xl px-4 py-3 text-muted hover:bg-tint-soft"
            }
          >
            {item.label}
          </Link>
        ))}
      </nav>
      <div className="ml-auto flex items-center gap-3">
        <Suspense fallback={bellPlaceholder}>
          <Reminders userId={userId} />
        </Suspense>
        <ThemeToggle />
        <form action={signOut}>
          <button className="min-h-11 rounded-xl border border-line bg-surface px-3.5 text-[13px] font-medium text-ink hover:bg-tint">
            Sign out
          </button>
        </form>
        <div aria-hidden="true" className="flex h-10 w-10 items-center justify-center rounded-full bg-deep font-bold text-amber">
          {initial}
        </div>
      </div>
    </header>
  );
}
