import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// "Allow" on /connect-extension: only for our extension IDs, only with a session; creates a
// 'connect' token (hash only) and replaces the oldest only when asked.

const EXT = "keangmekinmohnkncijadngolelcmkkm";
const NONCE = "N".repeat(43);
const TOKEN_ID = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";

const state = vi.hoisted(() => ({
  user: { id: "u1" } as { id: string } | null,
  rpc: [] as [string, Record<string, unknown>][],
  reply: { data: null as unknown, error: null as unknown },
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push([fn, args]);
      return state.reply;
    },
  }),
}));

process.env.EXTENSION_ORIGINS = `chrome-extension://${EXT}`;
const { allowExtension } = await import("@/app/connect-extension/actions");

beforeEach(() => {
  state.user = { id: "u1" };
  state.rpc = [];
  state.reply = { data: TOKEN_ID, error: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("allowExtension", () => {
  it("creates a 'connect' token and returns it once with its id; only the hash is sent", async () => {
    const res = await allowExtension(EXT, NONCE, false);
    if (!res.ok) throw new Error("expected ok");
    expect(res.tokenId).toBe(TOKEN_ID);
    expect(res.token).toMatch(/^hle_[A-Za-z0-9_-]{43}$/);
    const [fn, args] = state.rpc[0];
    expect(fn).toBe("connect_extension_token");
    expect(args).toEqual({
      p_name: expect.stringMatching(/^Chrome extension \(connected \d{1,2} \w{3} \d{4}\)$/),
      p_hash: createHash("sha256").update(res.token).digest("hex"),
      p_prefix: res.token.slice(0, 8),
      p_replace_oldest: false,
    });
    expect(JSON.stringify(args)).not.toContain(res.token);
  });

  it("replaces the oldest only for an explicit true", async () => {
    await allowExtension(EXT, NONCE, true);
    await allowExtension(EXT, NONCE, "true");
    await allowExtension(EXT, NONCE, 1);
    expect(state.rpc.map(([, a]) => a.p_replace_oldest)).toEqual([true, false, false]);
  });

  it.each([
    ["another extension", "abcdefghijklmnopabcdefghijklmnop", NONCE],
    ["a malformed id", "not-an-extension", NONCE],
    ["no id", undefined, NONCE],
    ["a short nonce", EXT, "abc"],
    ["a nonce with odd characters", EXT, `${"N".repeat(42)}!`],
  ])("refuses %s before touching the database", async (_l, ext, nonce) => {
    const res = await allowExtension(ext, nonce, false);
    expect(res).toEqual({ ok: false, code: "error", message: expect.stringMatching(/connect link isn't valid/) });
    expect(state.rpc).toHaveLength(0);
  });

  it("needs a session", async () => {
    state.user = null;
    expect(await allowExtension(EXT, NONCE, false)).toEqual({ ok: false, code: "error", message: expect.stringMatching(/session has expired/) });
    expect(state.rpc).toHaveLength(0);
  });

  it("reports the token limit so the page can ask to replace", async () => {
    state.reply = { data: null, error: { message: "token_limit" } };
    expect(await allowExtension(EXT, NONCE, false)).toEqual({ ok: false, code: "limit" });
  });

  it("other errors get a friendly message", async () => {
    state.reply = { data: null, error: { message: "boom" } };
    expect(await allowExtension(EXT, NONCE, false)).toEqual({ ok: false, code: "error", message: expect.stringMatching(/couldn't connect/) });
  });
});
