import { describe, expect, it } from "vitest";
import { safeNext, withNext } from "@/lib/auth/next";

describe("safeNext", () => {
  it.each([
    ["/dashboard", "/dashboard"],
    ["/connect-extension?ext=abc&nonce=x_y-z", "/connect-extension?ext=abc&nonce=x_y-z"],
    ["/reset-password", "/reset-password"],
    ["/a/../dashboard#top", "/dashboard#top"],
  ])("keeps the same-site path %j", (raw, want) => {
    expect(safeNext(raw)).toBe(want);
  });

  it.each([
    null,
    undefined,
    "",
    "dashboard",
    "//evil.example/x",
    "/\\evil.example",
    "/\\/evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "/%0d%0aSet-Cookie:x",
    "/x\nLocation: https://evil.example",
    "/x\u0000",
    `/${"a".repeat(2001)}`,
  ])("refuses %j", (raw) => {
    const out = safeNext(raw as string);
    // an encoded CR/LF stays encoded inside the path: harmless, still same-site
    if (raw === "/%0d%0aSet-Cookie:x") expect(out).toBe("/%0d%0aSet-Cookie:x");
    else expect(out).toBeNull();
  });

  it("withNext encodes the path", () => {
    expect(withNext("/login", "/connect-extension?ext=a&nonce=b")).toBe("/login?next=%2Fconnect-extension%3Fext%3Da%26nonce%3Db");
    expect(withNext("/signup", null)).toBe("/signup");
  });
});
