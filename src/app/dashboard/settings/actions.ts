"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { firstIssue } from "@/lib/jobs/schema";
import { generateToken } from "@/lib/extension/token";
import { TOKEN_LIST_COLUMNS, TokenName, type ExtensionTokenRow } from "@/lib/extension/tokens";

export type CreateTokenResult = { ok: true; token: string; row: ExtensionTokenRow } | { ok: false; message: string };
export type RevokeTokenResult = { ok: true } | { ok: false; message: string };

const EXPIRED = "Your session has expired. Please log in again.";

async function session() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  return { supabase, user };
}

/**
 * Create a token for the signed-in user. The plain token is returned ONCE, here; only its
 * hash goes to the database (create_extension_token acts for auth.uid()).
 */
export async function createExtensionToken(name: unknown): Promise<CreateTokenResult> {
  const parsed = TokenName.safeParse(name);
  if (!parsed.success) return { ok: false, message: firstIssue(parsed.error) };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { token, hash, prefix } = generateToken();
  const { data: id, error } = await supabase.rpc("create_extension_token", { p_name: parsed.data, p_hash: hash, p_prefix: prefix });
  if (error || typeof id !== "string") {
    if (error?.message?.includes("token_limit")) {
      return { ok: false, message: "You can have up to 5 active tokens. Revoke one you no longer use first." };
    }
    console.error("create_extension_token failed", error);
    return { ok: false, message: "We couldn't create a token. Please try again." };
  }

  const { data: row, error: readError } = await supabase.from("extension_tokens").select(TOKEN_LIST_COLUMNS).eq("id", id).maybeSingle();
  if (readError || !row) console.error("reading the new token failed", readError);
  const fallback: ExtensionTokenRow = { id, name: parsed.data, prefix, created_at: new Date().toISOString(), last_used_at: null };
  return { ok: true, token, row: (row as ExtensionTokenRow | null) ?? fallback };
}

export async function revokeExtensionToken(id: unknown): Promise<RevokeTokenResult> {
  const parsedId = z.uuid().safeParse(id);
  if (!parsedId.success) return { ok: false, message: "This token no longer exists. Refresh the page." };

  const { supabase, user } = await session();
  if (!user) return { ok: false, message: EXPIRED };

  const { data, error } = await supabase.rpc("revoke_extension_token", { p_id: parsedId.data });
  if (error) {
    console.error("revoke_extension_token failed", error);
    return { ok: false, message: "We couldn't revoke this token. Please try again." };
  }
  if (data !== true) return { ok: false, message: "This token no longer exists. Refresh the page." };
  return { ok: true };
}
