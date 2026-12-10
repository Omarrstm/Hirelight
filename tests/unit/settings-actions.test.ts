import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Settings → extension tokens: the plain token is returned once and only its hash reaches
// the database; revoking goes through the RPC for the signed-in user.

const USER = "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
const TOKEN_ID = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";

const state = vi.hoisted(() => ({
  user: { id: "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b" } as { id: string } | null,
  rpc: [] as [string, Record<string, unknown>][],
  rpcReply: { data: null as unknown, error: null as unknown },
  row: null as unknown,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push([fn, args]);
      return state.rpcReply;
    },
    from: () => {
      const b: Record<string, unknown> = {};
      b.select = () => b;
      b.eq = () => b;
      b.maybeSingle = async () => ({ data: state.row, error: null });
      return b;
    },
  }),
}));

const { createExtensionToken, revokeExtensionToken } = await import("@/app/dashboard/settings/actions");

beforeEach(() => {
  state.user = { id: USER };
  state.rpc = [];
  state.rpcReply = { data: TOKEN_ID, error: null };
  state.row = { id: TOKEN_ID, name: "Laptop", prefix: "hle_abcd", created_at: "2026-12-10T10:00:00Z", last_used_at: null };
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("createExtensionToken", () => {
  it("returns the plain token once and stores only its SHA-256", async () => {
    const res = await createExtensionToken("  Laptop  ");
    if (!res.ok) throw new Error(res.message);
    expect(res.token).toMatch(/^hle_[A-Za-z0-9_-]{43}$/);
    expect(state.rpc).toHaveLength(1);
    const [fn, args] = state.rpc[0];
    expect(fn).toBe("create_extension_token");
    expect(args).toEqual({ p_name: "Laptop", p_hash: createHash("sha256").update(res.token).digest("hex"), p_prefix: res.token.slice(0, 8) });
    expect(JSON.stringify(args)).not.toContain(res.token);
    expect(JSON.stringify(res.row)).not.toContain(res.token);
  });

  it("never sends a user id: the database uses auth.uid()", async () => {
    await createExtensionToken("Laptop");
    expect(Object.keys(state.rpc[0][1]).some((k) => k.includes("user"))).toBe(false);
  });

  it.each(["", "   ", "x".repeat(61), null, 5])("rejects the name %j before the database", async (name) => {
    expect((await createExtensionToken(name)).ok).toBe(false);
    expect(state.rpc).toHaveLength(0);
  });

  it("needs a session", async () => {
    state.user = null;
    expect(await createExtensionToken("Laptop")).toEqual({ ok: false, message: expect.stringMatching(/session has expired/) });
    expect(state.rpc).toHaveLength(0);
  });

  it("explains the 5-token limit", async () => {
    state.rpcReply = { data: null, error: { message: "token_limit", code: "P0001" } };
    expect(await createExtensionToken("Laptop")).toEqual({ ok: false, message: expect.stringMatching(/up to 5 active tokens/) });
  });

  it("gives a friendly message on other errors", async () => {
    state.rpcReply = { data: null, error: { message: "boom" } };
    expect(await createExtensionToken("Laptop")).toEqual({ ok: false, message: "We couldn't create a token. Please try again." });
  });
});

describe("revokeExtensionToken", () => {
  it("revokes through the RPC", async () => {
    state.rpcReply = { data: true, error: null };
    expect(await revokeExtensionToken(TOKEN_ID)).toEqual({ ok: true });
    expect(state.rpc).toEqual([["revoke_extension_token", { p_id: TOKEN_ID }]]);
  });

  it("reports a token that isn't the caller's (or is already revoked) as gone", async () => {
    state.rpcReply = { data: false, error: null };
    expect(await revokeExtensionToken(TOKEN_ID)).toEqual({ ok: false, message: expect.stringMatching(/no longer exists/) });
  });

  it.each(["nope", "", null, "1; drop table extension_tokens"])("rejects the id %j before the database", async (id) => {
    expect((await revokeExtensionToken(id)).ok).toBe(false);
    expect(state.rpc).toHaveLength(0);
  });

  it("needs a session", async () => {
    state.user = null;
    expect((await revokeExtensionToken(TOKEN_ID)).ok).toBe(false);
    expect(state.rpc).toHaveLength(0);
  });
});
