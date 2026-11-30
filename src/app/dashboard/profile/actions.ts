"use server";

import { createClient } from "@/lib/supabase/server";
import { ProfileInput } from "@/lib/cv/schema";
import { toSaveProfilePayload, type ProfileFormValues } from "@/lib/cv/profile-mapping";
import { loadProfileForm } from "./load";

export type SaveProfileResult = { ok: true; values: ProfileFormValues } | { ok: false; message: string };

export async function saveProfile(input: unknown): Promise<SaveProfileResult> {
  const parsed = ProfileInput.safeParse(input);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue ? `Check ${issue.path.join(" › ") || "the form"}: ${issue.message}` : "Check the form." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, message: "Your session has expired. Please log in again." };

  const cvPath = parsed.data.cv_path;
  if (cvPath && !cvPath.startsWith(`${user.id}/`)) return { ok: false, message: "Invalid CV file." };

  // One transaction, run as the user (security invoker), so RLS checks every row.
  const { error } = await supabase.rpc("save_profile", { p_profile: toSaveProfilePayload(parsed.data) });
  if (error) {
    console.error("save_profile failed", error);
    return { ok: false, message: "We couldn't save your profile. Please try again." };
  }

  // Remove the user's other CV files (replaced or abandoned uploads), keeping the saved one.
  const { data: files } = await supabase.storage.from("cvs").list(user.id, { limit: 100 });
  const stale = (files ?? [])
    .map((f) => `${user.id}/${f.name}`)
    .filter((path) => path !== cvPath);
  if (stale.length) {
    const { error: removeError } = await supabase.storage.from("cvs").remove(stale);
    if (removeError) console.warn("stale CV cleanup failed", removeError);
  }

  // Return the saved state so new roles get their DB ids. Without them, the next save
  // would delete and re-insert those roles (and lose their tailored bullets).
  const saved = await loadProfileForm(supabase);
  if (!saved) return { ok: false, message: "Saved, but we couldn't reload your profile. Refresh the page." };
  return { ok: true, values: saved.values };
}
