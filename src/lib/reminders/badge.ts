// What the tracker cards and the bell say about reminders. Pure: same output on server and client.
import { relativeDate } from "@/lib/jobs/board";
import { hasReminders, type TrackerJob } from "@/lib/jobs/schema";
import { daysBetween, formatInterview, todayIn } from "./time";

const HOUR = 3_600_000;
export const INTERVIEW_WINDOW_MS = 48 * HOUR;
export const SNOOZE_DAYS = 3;
export const SUGGESTED_FOLLOW_UP_DAYS = 7;

export type FollowUpBadge = { tone: "overdue" | "today" | "soon"; label: string };

/**
 * "Overdue" / "Follow up today" / "Follow up tomorrow" / "Follow up in N days", by calendar day
 * in the user's zone. Nothing for jobs without a date or outside Applied/Interview.
 */
export function followUpBadge(job: Pick<TrackerJob, "status" | "follow_up_on">, tz: string, now: number): FollowUpBadge | null {
  if (!job.follow_up_on || !hasReminders(job.status)) return null;
  const days = daysBetween(todayIn(tz, now), job.follow_up_on);
  if (days < 0) return { tone: "overdue", label: "Overdue" };
  if (days === 0) return { tone: "today", label: "Follow up today" };
  if (days === 1) return { tone: "soon", label: "Follow up tomorrow" };
  return { tone: "soon", label: `Follow up in ${days} days` };
}

/** The card's status line: "Interview · Tue 14:00" when an interview time is set, else "Applied 3 days ago". */
export function statusLine(job: Pick<TrackerJob, "status" | "status_changed_at" | "interview_at">, tz: string, now: number): string {
  if (job.status === "interview" && job.interview_at) return `Interview · ${formatInterview(job.interview_at, tz, now)}`;
  return relativeDate(job.status, job.status_changed_at, now);
}

// ---------- the bell ----------
export type ReminderJob = Pick<
  TrackerJob,
  "id" | "title" | "company" | "status" | "follow_up_on" | "interview_at" | "interview_dismissed_at"
>;

export type ReminderItem =
  | { kind: "follow-up"; jobId: string; title: string; company: string | null; label: string; overdue: boolean; sortKey: number }
  | { kind: "interview"; jobId: string; title: string; company: string | null; label: string; overdue: false; sortKey: number };

export const isFollowUpDue = (job: ReminderJob, today: string): boolean =>
  hasReminders(job.status) && !!job.follow_up_on && job.follow_up_on <= today;

export function isInterviewSoon(job: ReminderJob, now: number): boolean {
  if (!hasReminders(job.status) || !job.interview_at || job.interview_dismissed_at) return false;
  const t = Date.parse(job.interview_at);
  return t >= now && t <= now + INTERVIEW_WINDOW_MS;
}

/** Bell items: interviews in the next 48 h (soonest first), then due follow-ups (oldest first). */
export function selectReminders(jobs: ReminderJob[], tz: string, now: number): ReminderItem[] {
  const today = todayIn(tz, now);
  const items: ReminderItem[] = [];
  for (const j of jobs) {
    const base = { jobId: j.id, title: j.title, company: j.company };
    if (isInterviewSoon(j, now)) {
      items.push({ ...base, kind: "interview", overdue: false, label: `Interview · ${formatInterview(j.interview_at!, tz, now)}`, sortKey: Date.parse(j.interview_at!) });
    }
    if (isFollowUpDue(j, today)) {
      const overdue = j.follow_up_on! < today;
      items.push({ ...base, kind: "follow-up", overdue, label: overdue ? "Follow-up overdue" : "Follow up today", sortKey: daysBetween(today, j.follow_up_on!) });
    }
  }
  const rank = (i: ReminderItem) => (i.kind === "interview" ? 0 : 1);
  return items.sort((a, b) => rank(a) - rank(b) || a.sortKey - b.sortKey || a.title.localeCompare(b.title));
}
