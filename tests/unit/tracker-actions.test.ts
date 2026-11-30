import { beforeEach, describe, expect, it, vi } from "vitest";

// ---- a recording fake of the Supabase query builder ----
type Call = [method: string, ...args: unknown[]];
type Reply = { data: unknown; error: unknown };

const state = vi.hoisted(() => ({
  user: { id: "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b" } as { id: string } | null,
  calls: [] as unknown[][],
  reply: { data: null, error: null } as { data: unknown; error: unknown },
  fromCalled: 0,
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: state.user } }) },
    from: (table: string) => {
      state.fromCalled++;
      state.calls.push(["from", table]);
      const builder: Record<string, unknown> = {};
      for (const m of ["select", "insert", "update", "delete", "eq", "order"]) {
        builder[m] = (...args: unknown[]) => {
          state.calls.push([m, ...args]);
          return builder;
        };
      }
      const finish = (m: string) => async () => {
        state.calls.push([m]);
        return state.reply;
      };
      builder.single = finish("single");
      builder.maybeSingle = finish("maybeSingle");
      // awaiting the builder itself (delete().select())
      builder.then = (resolve: (r: Reply) => void) => resolve(state.reply);
      return builder;
    },
  }),
}));

const { createJob, updateJob, setJobStatus, deleteJob } = await import("@/app/dashboard/tracker/actions");

const USER = "8b7f6a1e-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
const JOB = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";
const row = (extra: object = {}) => ({
  id: JOB, title: "Frontend Engineer", company: "Northgate", post_text: null, match_score: null,
  status: "saved", status_changed_at: "2026-11-28T10:00:00Z", created_at: "2026-11-28T10:00:00Z", ...extra,
});
const calls = () => state.calls as Call[];
const has = (method: string, ...args: unknown[]) =>
  calls().some(([m, ...a]) => m === method && JSON.stringify(a) === JSON.stringify(args));

beforeEach(() => {
  state.user = { id: USER };
  state.calls = [];
  state.reply = { data: row(), error: null };
  state.fromCalled = 0;
  vi.spyOn(console, "error").mockImplementation(() => {});
});

describe("setJobStatus", () => {
  it("updates only the status, scoped to the job AND the signed-in user", async () => {
    state.reply = { data: row({ status: "interview" }), error: null };
    const res = await setJobStatus(JOB, "interview");
    expect(res).toEqual({ ok: true, job: row({ status: "interview" }) });
    expect(has("update", { status: "interview" })).toBe(true);
    expect(has("eq", "id", JOB)).toBe(true);
    expect(has("eq", "user_id", USER)).toBe(true);
  });

  it.each(["hired", "", null, 3, "SAVED"])("rejects an unknown status %j before touching the DB", async (status) => {
    const res = await setJobStatus(JOB, status);
    expect(res.ok).toBe(false);
    expect(state.fromCalled).toBe(0);
  });

  it.each(["not-a-uuid", "", null, "1; drop table jobs"])("rejects a bad id %j before touching the DB", async (id) => {
    const res = await setJobStatus(id, "applied");
    expect(res.ok).toBe(false);
    expect(state.fromCalled).toBe(0);
  });

  it("requires a session", async () => {
    state.user = null;
    const res = await setJobStatus(JOB, "applied");
    expect(res).toEqual({ ok: false, message: expect.stringMatching(/session has expired/) });
    expect(state.fromCalled).toBe(0);
  });

  it("reports a job that isn't the user's (RLS hides it: no row back) as not found", async () => {
    state.reply = { data: null, error: null };
    const res = await setJobStatus(JOB, "offer");
    expect(res).toEqual({ ok: false, message: expect.stringMatching(/no longer exists/) });
  });

  it("returns a friendly message on a DB error instead of throwing", async () => {
    state.reply = { data: null, error: { message: "boom", code: "500" } };
    const res = await setJobStatus(JOB, "offer");
    expect(res).toEqual({ ok: false, message: "We couldn't move this job. Please try again." });
  });
});

describe("updateJob", () => {
  it("trims fields and turns an empty company into null", async () => {
    await updateJob(JOB, { title: "  Senior Dev  ", company: "   " });
    expect(has("update", { title: "Senior Dev", company: null })).toBe(true);
    expect(has("eq", "user_id", USER)).toBe(true);
  });

  it("refuses to change the owner, score or timestamps", async () => {
    for (const patch of [{ user_id: "x" }, { match_score: 99 }, { status_changed_at: "2020-01-01" }, { title: "t", user_id: USER }]) {
      const res = await updateJob(JOB, patch);
      expect(res.ok).toBe(false);
    }
    expect(state.fromCalled).toBe(0);
  });

  it("rejects an empty patch and a blank title", async () => {
    expect((await updateJob(JOB, {})).ok).toBe(false);
    expect((await updateJob(JOB, { title: "   " })).ok).toBe(false);
    expect((await updateJob(JOB, { title: "x".repeat(201) })).ok).toBe(false);
    expect(state.fromCalled).toBe(0);
  });
});

describe("createJob", () => {
  it("inserts for the signed-in user with status saved, ignoring anything else sent", async () => {
    const res = await createJob({ title: "Mobile Dev", company: "Lumen", post_text: "", user_id: "someone-else", status: "offer" });
    expect(res.ok).toBe(true);
    expect(has("insert", { title: "Mobile Dev", company: "Lumen", post_text: null, user_id: USER, status: "saved" })).toBe(true);
  });

  it("validates before inserting", async () => {
    expect((await createJob({ title: "" })).ok).toBe(false);
    expect((await createJob({ title: "x", post_text: "y".repeat(20_001) })).ok).toBe(false);
    expect(state.fromCalled).toBe(0);
  });
});

describe("deleteJob", () => {
  it("deletes scoped to the user", async () => {
    state.reply = { data: [{ id: JOB }], error: null };
    expect(await deleteJob(JOB)).toEqual({ ok: true });
    expect(has("delete")).toBe(true);
    expect(has("eq", "user_id", USER)).toBe(true);
  });

  it("reports not found when no row was deleted (someone else's job)", async () => {
    state.reply = { data: [], error: null };
    expect(await deleteJob(JOB)).toEqual({ ok: false, message: expect.stringMatching(/no longer exists/) });
  });
});
