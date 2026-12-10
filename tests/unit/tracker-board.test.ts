import { describe, expect, it } from "vitest";
import {
  boardReducer,
  boardStats,
  groupByStatus,
  initialBoard,
  relativeDate,
  tileIndex,
  visibleJobs,
  type BoardAction,
  type BoardState,
} from "@/lib/jobs/board";
import type { JobStatus, TrackerJob } from "@/lib/jobs/schema";

const T0 = "2026-11-20T10:00:00.000Z";
const job = (id: string, status: JobStatus, changed = T0, extra: Partial<TrackerJob> = {}): TrackerJob => ({
  id,
  title: `Job ${id}`,
  company: `Co ${id}`,
  location: null,
  url: null,
  post_text: null,
  match_score: null,
  status,
  status_changed_at: changed,
  created_at: T0,
  interview_at: null,
  follow_up_on: null,
  interview_dismissed_at: null,
  ...extra,
});

const run = (state: BoardState, ...actions: BoardAction[]) => actions.reduce(boardReducer, state);
const statusOf = (s: BoardState, id: string) => visibleJobs(s).find((j) => j.id === id)?.status;
const AT = "2026-11-28T09:00:00.000Z";

describe("optimistic status moves", () => {
  const start = initialBoard([job("a", "applied"), job("b", "saved")]);

  it("shows a move immediately, before the server answers", () => {
    const s = run(start, { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT });
    expect(statusOf(s, "a")).toBe("interview");
    expect(visibleJobs(s).find((j) => j.id === "a")?.status_changed_at).toBe(AT);
    expect(s.confirmed.find((j) => j.id === "a")?.status).toBe("applied"); // not confirmed yet
  });

  it("keeps the server row when the move succeeds", () => {
    const serverRow = job("a", "interview", "2026-11-28T09:00:01.000Z");
    const s = run(
      start,
      { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT },
      { type: "move-ok", job: serverRow, reqId: 1 },
    );
    expect(s.pending).toEqual({});
    expect(visibleJobs(s).find((j) => j.id === "a")).toEqual(serverRow);
  });

  it("rolls back to the last confirmed column when the move fails", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "offer", reqId: 1, at: AT },
      { type: "move-fail", id: "a", reqId: 1 },
    );
    expect(statusOf(s, "a")).toBe("applied");
    expect(s.pending).toEqual({});
  });

  it("two quick moves: first fails, second succeeds -> lands on the second", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT },
      { type: "move-start", id: "a", status: "offer", reqId: 2, at: AT },
      { type: "move-fail", id: "a", reqId: 1 }, // stale failure must not undo move 2
    );
    expect(statusOf(s, "a")).toBe("offer");
    const done = run(s, { type: "move-ok", job: job("a", "offer", AT), reqId: 2 });
    expect(statusOf(done, "a")).toBe("offer");
    expect(done.pending).toEqual({});
  });

  it("two quick moves: second fails -> back to the last confirmed column", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT },
      { type: "move-ok", job: job("a", "interview", AT), reqId: 1 },
      { type: "move-start", id: "a", status: "offer", reqId: 2, at: AT },
      { type: "move-fail", id: "a", reqId: 2 },
    );
    expect(statusOf(s, "a")).toBe("interview");
  });

  it("an older success arriving late can't overwrite a newer confirmed move", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT },
      { type: "move-start", id: "a", status: "offer", reqId: 2, at: AT },
      { type: "move-ok", job: job("a", "offer", AT), reqId: 2 },
      { type: "move-ok", job: job("a", "interview", AT), reqId: 1 },
    );
    expect(statusOf(s, "a")).toBe("offer");
  });

  it("an older success while a newer move is pending keeps the pending move visible", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT },
      { type: "move-start", id: "a", status: "offer", reqId: 2, at: AT },
      { type: "move-ok", job: job("a", "interview", AT), reqId: 1 },
    );
    expect(statusOf(s, "a")).toBe("offer");
    expect(s.confirmed.find((j) => j.id === "a")?.status).toBe("interview");
    // ...and if the newer one then fails, the card goes to the confirmed column
    expect(statusOf(run(s, { type: "move-fail", id: "a", reqId: 2 }), "a")).toBe("interview");
  });

  it("ignores replies for a job deleted in the meantime", () => {
    const s = run(
      start,
      { type: "move-start", id: "a", status: "offer", reqId: 1, at: AT },
      { type: "remove", id: "a" },
      { type: "move-ok", job: job("a", "offer", AT), reqId: 1 },
    );
    expect(visibleJobs(s).map((j) => j.id)).toEqual(["b"]);
    expect(s.pending).toEqual({});
  });

  it("only moves the card that was moved", () => {
    const s = run(start, { type: "move-start", id: "a", status: "rejected", reqId: 1, at: AT });
    expect(statusOf(s, "b")).toBe("saved");
  });
});

describe("add / replace / remove", () => {
  it("adds new jobs on top and replaces edited ones", () => {
    let s = initialBoard([job("a", "saved")]);
    s = boardReducer(s, { type: "add", job: job("n", "saved") });
    expect(s.confirmed.map((j) => j.id)).toEqual(["n", "a"]);
    s = boardReducer(s, { type: "replace", job: job("a", "saved", T0, { title: "Edited" }) });
    expect(s.confirmed.find((j) => j.id === "a")?.title).toBe("Edited");
  });
});

describe("columns and stats", () => {
  const jobs = [
    job("old", "applied", "2026-11-01T00:00:00Z"),
    job("new", "applied", "2026-11-25T00:00:00Z"),
    job("i", "interview"),
    job("r1", "rejected"),
    job("r2", "rejected"),
    job("s", "saved"),
  ];

  it("groups into all five columns, newest move first", () => {
    const g = groupByStatus(jobs);
    expect(Object.keys(g)).toEqual(["saved", "applied", "interview", "offer", "rejected"]);
    expect(g.applied.map((j) => j.id)).toEqual(["new", "old"]);
    expect(g.offer).toEqual([]);
  });

  it("counts active (not rejected) and interviews", () => {
    expect(boardStats(jobs)).toEqual({ active: 4, interview: 1 });
    expect(boardStats([])).toEqual({ active: 0, interview: 0 });
  });

  it("stats follow optimistic moves", () => {
    const s = run(initialBoard(jobs), { type: "move-start", id: "s", status: "interview", reqId: 1, at: AT });
    expect(boardStats(visibleJobs(s))).toEqual({ active: 4, interview: 2 });
  });
});

describe("relativeDate", () => {
  const now = Date.parse("2026-11-28T12:00:00Z");
  const ago = (ms: number) => new Date(now - ms).toISOString();
  const H = 3_600_000;
  const D = 24 * H;

  it.each([
    ["saved", ago(5 * H), "Saved today"],
    ["applied", ago(D + H), "Applied yesterday"],
    ["applied", ago(5 * D), "Applied 5 days ago"],
    ["interview", ago(3 * D), "Interview 3 days ago"],
    ["interview", ago(7 * D), "Interview 1 week ago"],
    ["offer", ago(15 * D), "Offer 2 weeks ago"],
    ["saved", ago(45 * D), "Saved 1 month ago"],
    ["saved", ago(400 * D), "Saved 1 year ago"],
    ["rejected", ago(2 * D), "Closed"],
    ["saved", new Date(now + 60_000).toISOString(), "Saved today"], // clock skew: never "-1 days"
  ] as const)("%s %s -> %s", (status, iso, expected) => {
    expect(relativeDate(status, iso, now)).toBe(expected);
  });
});

describe("tileIndex", () => {
  it("is stable and in range", () => {
    const id = "6f1c2d1e-1b5a-4c7e-9a0b-2f3e4d5c6b7a";
    expect(tileIndex(id)).toBe(tileIndex(id));
    for (let i = 0; i < 50; i++) expect(tileIndex(crypto.randomUUID())).toBeLessThan(4);
  });
});

describe("reminder-only updates", () => {
  it("merges just the reminder fields and keeps an in-flight move", () => {
    const s0 = initialBoard([job("a", "saved", T0, { title: "Original" })]);
    const s1 = run(s0, { type: "move-start", id: "a", status: "interview", reqId: 1, at: AT });
    // The schedule dialog's save may come back before the move does, still saying "saved".
    const fromServer = job("a", "saved", T0, { title: "Stale title", interview_at: "2026-12-15T12:00:00.000Z", follow_up_on: "2026-12-20" });
    const s2 = run(s1, { type: "reminders", job: fromServer });
    const shown = visibleJobs(s2).find((j) => j.id === "a")!;
    expect(shown.status).toBe("interview");
    expect(shown.title).toBe("Original");
    expect(shown.interview_at).toBe("2026-12-15T12:00:00.000Z");
    expect(shown.follow_up_on).toBe("2026-12-20");
    expect(s2.pending.a?.reqId).toBe(1);
  });

  it("ignores a job that was deleted meanwhile", () => {
    const s0 = initialBoard([job("a", "applied")]);
    expect(run(s0, { type: "reminders", job: job("zzz", "applied", T0, { follow_up_on: "2026-12-20" }) })).toBe(s0);
  });
});
