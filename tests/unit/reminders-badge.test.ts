import { describe, expect, it } from "vitest";
import { followUpBadge, selectReminders, statusLine, type ReminderJob } from "@/lib/reminders/badge";
import { JOB_STATUSES, type JobStatus } from "@/lib/jobs/schema";

const at = (iso: string) => Date.parse(iso);
const NOW = at("2026-12-09T10:00:00Z"); // Wed 9 Dec; 12:00 in Beirut
const BEIRUT = "Asia/Beirut";

describe("followUpBadge", () => {
  it.each([
    ["2026-12-01", "overdue", "Overdue"],
    ["2026-12-08", "overdue", "Overdue"],
    ["2026-12-09", "today", "Follow up today"],
    ["2026-12-10", "soon", "Follow up tomorrow"],
    ["2026-12-12", "soon", "Follow up in 3 days"],
    ["2027-01-05", "soon", "Follow up in 27 days"],
  ] as const)("%s -> %s / %s", (date, tone, label) => {
    expect(followUpBadge({ status: "applied", follow_up_on: date }, BEIRUT, NOW)).toEqual({ tone, label });
  });

  it("shows for Applied and Interview only", () => {
    const shown = JOB_STATUSES.filter((status) => followUpBadge({ status, follow_up_on: "2026-12-09" }, BEIRUT, NOW));
    expect(shown).toEqual(["applied", "interview"]);
  });

  it("shows nothing without a date", () => {
    expect(followUpBadge({ status: "applied", follow_up_on: null }, BEIRUT, NOW)).toBeNull();
  });

  it("flips at the user's midnight, not the server's", () => {
    const late = at("2026-12-09T22:30:00Z"); // Thu 00:30 in Beirut, still Wed in UTC
    expect(followUpBadge({ status: "applied", follow_up_on: "2026-12-10" }, BEIRUT, late)?.label).toBe("Follow up today");
    expect(followUpBadge({ status: "applied", follow_up_on: "2026-12-10" }, "UTC", late)?.label).toBe("Follow up tomorrow");
    expect(followUpBadge({ status: "applied", follow_up_on: "2026-12-09" }, BEIRUT, late)?.label).toBe("Overdue");
  });

  it("flips at the right moment on Beirut's spring-forward night", () => {
    const job = { status: "applied" as const, follow_up_on: "2026-03-29" };
    expect(followUpBadge(job, BEIRUT, at("2026-03-28T21:59:00Z"))?.label).toBe("Follow up tomorrow"); // 23:59 EET
    expect(followUpBadge(job, BEIRUT, at("2026-03-28T22:00:00Z"))?.label).toBe("Follow up today"); // 01:00 EEST
  });

  it("doesn't flip early during Beirut's repeated hour in October", () => {
    const job = { status: "applied" as const, follow_up_on: "2026-10-25" };
    expect(followUpBadge(job, BEIRUT, at("2026-10-24T21:30:00Z"))?.label).toBe("Follow up tomorrow"); // second 23:30
    expect(followUpBadge(job, BEIRUT, at("2026-10-24T22:00:00Z"))?.label).toBe("Follow up today");
  });
});

describe("statusLine", () => {
  const base = { status_changed_at: "2026-12-06T10:00:00Z", interview_at: null };

  it("shows the interview time instead of 'Interview 3 days ago'", () => {
    expect(statusLine({ ...base, status: "interview", interview_at: "2026-12-15T12:00:00Z" }, BEIRUT, NOW)).toBe("Interview · Tue 14:00");
  });

  it("keeps the old text when no time is set, and for other columns", () => {
    expect(statusLine({ ...base, status: "interview" }, BEIRUT, NOW)).toBe("Interview 3 days ago");
    expect(statusLine({ ...base, status: "applied", interview_at: "2026-12-15T12:00:00Z" }, BEIRUT, NOW)).toBe("Applied 3 days ago");
  });
});

describe("selectReminders (the bell)", () => {
  let n = 0;
  const job = (status: JobStatus, extra: Partial<ReminderJob> = {}): ReminderJob => ({
    id: `job-${++n}`,
    title: extra.title ?? `Job ${n}`,
    company: null,
    status,
    follow_up_on: null,
    interview_at: null,
    interview_dismissed_at: null,
    ...extra,
  });
  const ids = (items: { jobId: string; kind: string }[]) => items.map((i) => `${i.kind}:${i.jobId}`);

  it("lists due and overdue follow-ups, not future ones", () => {
    const overdue = job("applied", { follow_up_on: "2026-12-01" });
    const today = job("interview", { follow_up_on: "2026-12-09" });
    const tomorrow = job("applied", { follow_up_on: "2026-12-10" });
    const items = selectReminders([tomorrow, today, overdue], BEIRUT, NOW);
    expect(ids(items)).toEqual([`follow-up:${overdue.id}`, `follow-up:${today.id}`]);
    expect(items.map((i) => [i.label, i.overdue])).toEqual([
      ["Follow-up overdue", true],
      ["Follow up today", false],
    ]);
  });

  it("lists interviews in the next 48 hours only, and not dismissed ones", () => {
    const soon = job("interview", { interview_at: "2026-12-10T07:30:00Z" });
    const edge = job("interview", { interview_at: new Date(NOW + 48 * 3_600_000).toISOString() });
    const tooFar = job("interview", { interview_at: new Date(NOW + 49 * 3_600_000).toISOString() });
    const past = job("interview", { interview_at: "2026-12-09T09:00:00Z" });
    const dismissed = job("interview", { interview_at: "2026-12-10T07:30:00Z", interview_dismissed_at: "2026-12-09T09:00:00Z" });
    const items = selectReminders([tooFar, edge, past, dismissed, soon], BEIRUT, NOW);
    expect(ids(items)).toEqual([`interview:${soon.id}`, `interview:${edge.id}`]);
    expect(items[0].label).toBe("Interview · Thu 09:30");
  });

  it("ignores Saved, Offer and Rejected jobs even with dates set", () => {
    const jobs = (["saved", "offer", "rejected"] as const).map((s) =>
      job(s, { follow_up_on: "2026-12-01", interview_at: "2026-12-10T07:30:00Z" }),
    );
    expect(selectReminders(jobs, BEIRUT, NOW)).toEqual([]);
  });

  it("puts interviews first, then the oldest follow-up", () => {
    const f1 = job("applied", { follow_up_on: "2026-12-05" });
    const both = job("interview", { follow_up_on: "2026-12-09", interview_at: "2026-12-10T07:30:00Z" });
    const i2 = job("interview", { interview_at: "2026-12-09T15:00:00Z" });
    expect(ids(selectReminders([f1, both, i2], BEIRUT, NOW))).toEqual([
      `interview:${i2.id}`,
      `interview:${both.id}`,
      `follow-up:${f1.id}`,
      `follow-up:${both.id}`,
    ]);
  });

  it("uses the user's 'today' for follow-ups", () => {
    const tomorrowInUtc = job("applied", { follow_up_on: "2026-12-10" });
    const late = at("2026-12-09T22:30:00Z");
    expect(selectReminders([tomorrowInUtc], BEIRUT, late)).toHaveLength(1);
    expect(selectReminders([tomorrowInUtc], "UTC", late)).toHaveLength(0);
  });
});
