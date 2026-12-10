import { beforeEach, describe, expect, it, vi } from "vitest";

// saveExtensionJob: calls only extension_save_job, passes the hash (never a user id), and
// maps the function's answer.

const state = vi.hoisted(() => ({
  rpc: [] as [string, Record<string, unknown>][],
  reply: { data: null as unknown, error: null as unknown },
  from: 0,
}));

vi.mock("@/lib/supabase/admin", () => ({
  adminClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpc.push([fn, args]);
      return state.reply;
    },
    from: () => {
      state.from++;
      throw new Error("no table access through the service role");
    },
  }),
}));

const { saveExtensionJob, revokeTokenByHash } = await import("@/lib/extension/save");

describe("revokeTokenByHash", () => {
  it("calls only extension_revoke_token with the hash", async () => {
    state.rpc = [];
    state.reply = { data: true, error: null };
    expect(await revokeTokenByHash("b".repeat(64))).toBe(true);
    expect(state.rpc).toEqual([["extension_revoke_token", { p_token_hash: "b".repeat(64) }]]);
    state.reply = { data: false, error: null };
    expect(await revokeTokenByHash("b".repeat(64))).toBe(false);
    state.reply = { data: null, error: { message: "denied" } };
    await expect(revokeTokenByHash("b".repeat(64))).rejects.toBeTruthy();
  });
});

const HASH = "a".repeat(64);
const JOB = { title: "Dev", company: null, location: "Remote", url: "https://acme.com/jobs/1", post_text: "x" };
const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  state.rpc = [];
  state.reply = { data: null, error: null };
  state.from = 0;
});

describe("saveExtensionJob", () => {
  it("calls extension_save_job with the hash and fields only", async () => {
    state.reply = { data: { status: "created", job_id: ID }, error: null };
    expect(await saveExtensionJob(HASH, JOB)).toEqual({ status: "created", jobId: ID });
    expect(state.rpc).toEqual([
      ["extension_save_job", { p_token_hash: HASH, p_title: "Dev", p_company: null, p_location: "Remote", p_url: "https://acme.com/jobs/1", p_post_text: "x" }],
    ]);
    expect(Object.keys(state.rpc[0][1]).some((k) => k.includes("user"))).toBe(false);
    expect(state.from).toBe(0);
  });

  it.each([
    [{ status: "duplicate", job_id: ID }, { status: "duplicate", jobId: ID }],
    [{ status: "invalid_token" }, { status: "invalid_token" }],
    [{ status: "rate_limited" }, { status: "rate_limited" }],
  ])("maps %j", async (data, want) => {
    state.reply = { data, error: null };
    expect(await saveExtensionJob(HASH, JOB)).toEqual(want);
  });

  it.each([null, {}, { status: "created" }, { status: "weird", job_id: ID }])("throws on an unexpected answer %j", async (data) => {
    state.reply = { data, error: null };
    await expect(saveExtensionJob(HASH, JOB)).rejects.toThrow();
  });

  it("throws on a database error", async () => {
    state.reply = { data: null, error: { message: "permission denied" } };
    await expect(saveExtensionJob(HASH, JOB)).rejects.toBeTruthy();
  });
});
