import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { formFromSaved, type SavedExperienceRow } from "@/lib/cv/profile-mapping";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** Loads the signed-in user's saved profile as form values (RLS scopes every query). */
export async function loadProfileForm(supabase: Supabase) {
  const { data: profile } = await supabase
    .from("profiles")
    .select("id, full_name, headline, email, location, languages, cv_path")
    .maybeSingle();
  if (!profile) return null;
  const [{ data: experiences }, { data: skills }] = await Promise.all([
    supabase
      .from("experiences")
      .select("id, role, company, start_date, start_precision, end_date, end_precision, bullets")
      .eq("profile_id", profile.id)
      .order("position")
      .order("created_at"),
    supabase.from("skills").select("name").eq("profile_id", profile.id).order("name"),
  ]);
  return {
    cvPath: profile.cv_path as string | null,
    values: formFromSaved(
      profile,
      (experiences ?? []) as SavedExperienceRow[],
      (skills ?? []).map((s) => s.name as string),
    ),
  };
}
