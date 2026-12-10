import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DELETE /api/extension/token: "Disconnect" revokes exactly the token the extension sends.

const state = vi.hoisted(() => ({ calls: [] as string[], revoked: true, throws: false }));

vi.mock("@/lib/extension/save", () => ({
  revokeTokenByHash: async (hash: string) => {
    state.calls.push(hash);
    if (state.throws) throw new Error("db down");
    return state.revoked;
  },
}));

const EXT = "chrome-extension://keangmekinmohnkncijadngolelcmkkm";
process.env.EXTENSION_ORIGINS = EXT;
const { DELETE, OPTIONS } = await import("@/app/api/extension/token/route");
const { isAllowedExtensionId } = await import("@/lib/extension/cors");

const TOKEN = `hle_${"B".repeat(43)}`;
const req = (origin: string | null = EXT, auth: string | null = `Bearer ${TOKEN}`) => {
  const headers = new Headers();
  if (origin) headers.set("origin", origin);
  if (auth) headers.set("authorization", auth);
  return new Request("https://hirelight.test/api/extension/token", { method: "DELETE", headers });
};

beforeEach(() => {
  state.calls = [];
  state.revoked = true;
  state.throws = false;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("DELETE /api/extension/token", () => {
  it("revokes the sent token by its hash: 204", async () => {
    const res = await DELETE(req());
    expect(res.status).toBe(204);
    expect(state.calls).toEqual([createHash("sha256").update(TOKEN).digest("hex")]);
    expect(res.headers.get("access-control-allow-origin")).toBe(EXT);
  });

  it("401 when the token is unknown or already revoked", async () => {
    state.revoked = false;
    const res = await DELETE(req());
    expect(res.status).toBe(401);
    expect((await res.json()).error).toBe("invalid_token");
  });

  it.each([null, "", "Bearer nope", `Basic ${TOKEN}`])("401 for authorization %j without touching the database", async (auth) => {
    expect((await DELETE(req(EXT, auth))).status).toBe(401);
    expect(state.calls).toHaveLength(0);
  });

  it.each(["https://evil.example", null])("403 for origin %j, before reading the token", async (origin) => {
    const res = await DELETE(req(origin));
    expect(res.status).toBe(403);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
    expect(state.calls).toHaveLength(0);
  });

  it("500 with a pointer to Settings when the database fails", async () => {
    state.throws = true;
    const res = await DELETE(req());
    expect(res.status).toBe(500);
    expect((await res.json()).message).toMatch(/settings/i);
  });

  it("the preflight allows DELETE for the extension only", async () => {
    const ok = await OPTIONS(new Request("https://hirelight.test/api/extension/token", { method: "OPTIONS", headers: { origin: EXT } }));
    expect(ok.status).toBe(204);
    expect(ok.headers.get("access-control-allow-methods")).toMatch(/DELETE/);
    const bad = await OPTIONS(new Request("https://hirelight.test/api/extension/token", { method: "OPTIONS", headers: { origin: "https://evil.example" } }));
    expect(bad.status).toBe(403);
  });
});

describe("isAllowedExtensionId", () => {
  it("accepts only IDs listed in EXTENSION_ORIGINS", () => {
    expect(isAllowedExtensionId("keangmekinmohnkncijadngolelcmkkm")).toBe(true);
    expect(isAllowedExtensionId("abcdefghijklmnopabcdefghijklmnop")).toBe(false);
    expect(isAllowedExtensionId("KEANGMEKINMOHNKNCIJADNGOLELCMKKM")).toBe(false);
    expect(isAllowedExtensionId(null)).toBe(false);
    expect(isAllowedExtensionId("abcdefghijklmnopabcdefghijklmnop", "chrome-extension://abcdefghijklmnopabcdefghijklmnop, chrome-extension://keangmekinmohnkncijadngolelcmkkm")).toBe(true);
  });
});
