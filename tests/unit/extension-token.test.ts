import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bearerToken, generateToken, hashToken, isTokenShaped, tokenPrefix } from "@/lib/extension/token";
import { lastUsedLabel } from "@/lib/extension/tokens";

describe("extension tokens", () => {
  it("are hle_ + 43 base64url chars, random each time", () => {
    const a = generateToken();
    const b = generateToken();
    expect(a.token).toMatch(/^hle_[A-Za-z0-9_-]{43}$/);
    expect(a.token).not.toBe(b.token);
    expect(isTokenShaped(a.token)).toBe(true);
  });

  it("store a SHA-256 hex hash and a short prefix, never the token", () => {
    const { token, hash, prefix } = generateToken();
    expect(hash).toBe(createHash("sha256").update(token).digest("hex"));
    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token.slice(4));
    expect(prefix).toBe(token.slice(0, 8));
    expect(prefix).toMatch(/^hle_[A-Za-z0-9_-]{4}$/);
    expect(tokenPrefix(token)).toBe(prefix);
  });

  it("hashing is stable and changes with any character", () => {
    const { token } = generateToken();
    expect(hashToken(token)).toBe(hashToken(token));
    const flipped = token.slice(0, -1) + (token.endsWith("A") ? "B" : "A");
    expect(hashToken(flipped)).not.toBe(hashToken(token));
  });

  it.each(["", "hle_", "hle_short", `xyz_${"a".repeat(43)}`, `hle_${"a".repeat(42)}`, `hle_${"a".repeat(44)}`, `hle_${"a".repeat(42)}=`, null, 42])(
    "rejects the shape %j",
    (s) => {
      expect(isTokenShaped(s)).toBe(false);
    },
  );

  it("reads only a well-formed Bearer header", () => {
    const { token } = generateToken();
    expect(bearerToken(`Bearer ${token}`)).toBe(token);
    expect(bearerToken(`bearer ${token}`)).toBe(token);
    expect(bearerToken(token)).toBeNull();
    expect(bearerToken(`Basic ${token}`)).toBeNull();
    expect(bearerToken(`Bearer ${token} extra`)).toBeNull();
    expect(bearerToken("Bearer hle_nope")).toBeNull();
    expect(bearerToken(null)).toBeNull();
  });
});

describe("lastUsedLabel", () => {
  const NOW = Date.parse("2026-12-10T12:00:00Z");
  it.each([
    [null, "Never used"],
    ["2026-12-10T11:59:30Z", "Used just now"],
    ["2026-12-10T11:55:00Z", "Used 5 minutes ago"],
    ["2026-12-10T11:00:00Z", "Used 1 hour ago"],
    ["2026-12-07T12:00:00Z", "Used 3 days ago"],
    ["2026-03-02T12:00:00Z", "Used on 2 Mar 2026"],
  ])("%s -> %s", (iso, want) => {
    expect(lastUsedLabel(iso, NOW)).toBe(want);
  });
});
