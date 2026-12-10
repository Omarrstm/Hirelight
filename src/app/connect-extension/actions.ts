"use server";

import { createClient } from "@/lib/supabase/server";
import { isAllowedExtensionId } from "@/lib/extension/cors";
import { NONCE_RE } from "@/lib/extension/connect-protocol";
import type { AllowResult } from "@/lib/extension/connect-flow";
import { generateToken } from "@/lib/extension/token";
import { shortDate } from "@/lib/extension/tokens";

/**
 * "Allow" on /connect-extension: create a token for the signed-in user and return it once, so
 * the page can hand it to the extension. `replaceOldest` is true only after the user clicked
 * "Replace & connect"; the database then revokes their oldest connect-created token.
 */
export async function allowExtension(ext: unknown, nonce: unknown, replaceOldest: unknown): Promise<AllowResult> {
  if (!isAllowedExtensionId(ext) || typeof nonce !== "string" || !NONCE_RE.test(nonce)) {
    return { ok: false, code: "error", message: "This connect link isn't valid. Open the Hirelight extension and click Connect again." };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return { ok: false, code: "error", message: "Your session has expired. Please log in again." };

  const { token, hash, prefix } = generateToken();
  const { data: id, error } = await supabase.rpc("connect_extension_token", {
    p_name: `Chrome extension (connected ${shortDate(new Date().toISOString())})`,
    p_hash: hash,
    p_prefix: prefix,
    p_replace_oldest: replaceOldest === true,
  });
  if (error || typeof id !== "string") {
    if (error?.message?.includes("token_limit")) return { ok: false, code: "limit" };
    console.error("connect_extension_token failed", error);
    return { ok: false, code: "error", message: "We couldn't connect the extension. Please try again." };
  }
  return { ok: true, token, tokenId: id };
}
