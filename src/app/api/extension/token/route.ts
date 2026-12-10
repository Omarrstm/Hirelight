import { allowedOrigin } from "@/lib/extension/cors";
import { fail, forbiddenOrigin, INVALID_TOKEN, json, preflight } from "@/lib/extension/respond";
import { revokeTokenByHash } from "@/lib/extension/save";
import { bearerToken, hashToken } from "@/lib/extension/token";

// "Disconnect" in the extension: the extension sends its own token and that one token is
// revoked (extension_revoke_token). Nothing else about the account is touched.

export const OPTIONS = preflight;

export async function DELETE(request: Request) {
  const origin = allowedOrigin(request);
  if (!origin) return forbiddenOrigin();

  const token = bearerToken(request.headers.get("authorization"));
  if (!token) return fail(origin, 401, "invalid_token", INVALID_TOKEN);

  let revoked: boolean;
  try {
    revoked = await revokeTokenByHash(hashToken(token));
  } catch (e) {
    console.error("extension_revoke_token failed", e);
    return fail(origin, 500, "server_error", "We couldn't revoke this token right now. Revoke it in Hirelight settings.");
  }
  // unknown or already revoked: say so, so the extension can tell the user
  if (!revoked) return fail(origin, 401, "invalid_token", INVALID_TOKEN);
  return json(origin, 204, null);
}
