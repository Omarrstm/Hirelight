import "server-only";
import { createHash, randomBytes } from "node:crypto";

// Personal extension tokens: "hle_" + 32 random bytes as base64url (43 chars, 256 bits).
// Only the SHA-256 hash is stored. With this much randomness a slow password hash (bcrypt,
// argon2) adds nothing, and a plain hash lets the database find the token by index.

export const TOKEN_PREFIX = "hle_";
const TOKEN_RE = /^hle_[A-Za-z0-9_-]{43}$/;

export const isTokenShaped = (s: unknown): s is string => typeof s === "string" && TOKEN_RE.test(s);

export const hashToken = (token: string): string => createHash("sha256").update(token, "utf8").digest("hex");

/** What the settings list shows so the user can tell tokens apart: "hle_ab12". */
export const tokenPrefix = (token: string): string => token.slice(0, TOKEN_PREFIX.length + 4);

export function generateToken(): { token: string; hash: string; prefix: string } {
  const token = TOKEN_PREFIX + randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), prefix: tokenPrefix(token) };
}

/** The token from an `Authorization: Bearer hle_…` header, or null. */
export function bearerToken(header: string | null): string | null {
  const m = header?.match(/^Bearer\s+(\S+)$/i);
  return m && isTokenShaped(m[1]) ? m[1] : null;
}
