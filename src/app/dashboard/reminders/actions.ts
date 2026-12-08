"use server";

import { createClient } from "@/lib/supabase/server";
import { isValidTimeZone } from "@/lib/reminders/time";

export type SaveTimeZoneResult = { ok: true } | { ok: false };

/** Saves the browser's IANA time zone on the user's profile (used to show and compute reminders). */
export async function saveTimeZone(tz: unknown): Promise<SaveTimeZoneResult> {
  if (!isValidTimeZone(tz)) return { ok: false };
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false };

  const { data, error } = await supabase.from("profiles").update({ timezone: tz }).eq("user_id", user.id).select("timezone");
  if (error || !data?.length) {
    if (error) console.error("saveTimeZone failed", error);
    return { ok: false };
  }
  return { ok: true };
}
