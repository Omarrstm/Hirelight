"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { saveTimeZone } from "@/app/dashboard/reminders/actions";
import { isValidTimeZone } from "@/lib/reminders/time";

/** Saves the browser's time zone on the profile when it differs, then re-renders with it. Renders nothing. */
export function TimezoneSync({ saved }: { saved: string | null }) {
  const router = useRouter();

  useEffect(() => {
    let tz: string | undefined;
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return;
    }
    if (!isValidTimeZone(tz) || tz === saved) return;
    let cancelled = false;
    saveTimeZone(tz)
      .then((res) => {
        if (res.ok && !cancelled) router.refresh();
      })
      .catch(() => {}); // try again on the next page load
    return () => {
      cancelled = true;
    };
  }, [saved, router]);

  return null;
}
