import "server-only";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;
export type ActiveToken = { id: string; name: string; created_at: string; last_used_at: string | null; source: "manual" | "connect" };

/** The user's active tokens, oldest first. RLS scopes the query; the user_id filter is a second guard. */
export async function loadActiveTokens(supabase: Supabase, userId: string): Promise<{ tokens: ActiveToken[]; loadedAt: number }> {
  const loadedAt = Date.now();
  const { data, error } = await supabase
    .from("extension_tokens")
    .select("id, name, created_at, last_used_at, source")
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: true });
  if (error) console.error("listing extension tokens failed", error);
  return { tokens: (data ?? []) as ActiveToken[], loadedAt };
}
