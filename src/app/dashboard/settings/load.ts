import "server-only";
import type { createClient } from "@/lib/supabase/server";
import { TOKEN_LIST_COLUMNS, type ExtensionTokenRow } from "@/lib/extension/tokens";

type Supabase = Awaited<ReturnType<typeof createClient>>;

/** The user's active extension tokens, newest first (never the hash). RLS scopes the query; the user_id filter is a second guard. */
export async function listExtensionTokens(supabase: Supabase, userId: string): Promise<{ tokens: ExtensionTokenRow[]; loadedAt: number } | null> {
  const loadedAt = Date.now();
  const { data, error } = await supabase
    .from("extension_tokens")
    .select(TOKEN_LIST_COLUMNS)
    .eq("user_id", userId)
    .is("revoked_at", null)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("listing extension tokens failed", error);
    return null;
  }
  return { tokens: (data ?? []) as ExtensionTokenRow[], loadedAt };
}
