import { JOB_STATUSES, STATUS_LABEL, type JobStatus, type TrackerJob } from "./schema";

// ---------- optimistic board state ----------
// `confirmed` is what the server last told us. `pending` holds moves still in flight.
// The board shows confirmed + pending, so a failed move falls back to the last
// confirmed column even if the user moved the card again in the meantime.

export type PendingMove = { status: JobStatus; reqId: number; at: string };

export type BoardState = {
  confirmed: TrackerJob[];
  pending: Record<string, PendingMove>;
  /** reqId of the newest server row applied per job, so an older reply can't overwrite a newer one. */
  appliedReq: Record<string, number>;
};

export type BoardAction =
  | { type: "move-start"; id: string; status: JobStatus; reqId: number; at: string }
  | { type: "move-ok"; job: TrackerJob; reqId: number }
  | { type: "move-fail"; id: string; reqId: number }
  | { type: "add"; job: TrackerJob }
  | { type: "replace"; job: TrackerJob }
  /** Only the reminder fields of a server row: never touches status or an in-flight move. */
  | { type: "reminders"; job: Pick<TrackerJob, "id" | (typeof REMINDER_FIELDS)[number]> }
  | { type: "remove"; id: string };

export const REMINDER_FIELDS = ["follow_up_on", "interview_at", "interview_dismissed_at"] as const;

export const initialBoard = (jobs: TrackerJob[]): BoardState => ({ confirmed: jobs, pending: {}, appliedReq: {} });

function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  if (!(key in record)) return record;
  const next = { ...record };
  delete next[key];
  return next;
}

export function boardReducer(state: BoardState, action: BoardAction): BoardState {
  switch (action.type) {
    case "move-start": {
      if (!state.confirmed.some((j) => j.id === action.id)) return state;
      return { ...state, pending: { ...state.pending, [action.id]: { status: action.status, reqId: action.reqId, at: action.at } } };
    }
    case "move-ok": {
      const { job, reqId } = action;
      if (!state.confirmed.some((j) => j.id === job.id)) return state; // deleted meanwhile
      const pending = state.pending[job.id]?.reqId === reqId ? without(state.pending, job.id) : state.pending;
      if ((state.appliedReq[job.id] ?? 0) > reqId) return { ...state, pending };
      return {
        confirmed: state.confirmed.map((j) => (j.id === job.id ? job : j)),
        pending,
        appliedReq: { ...state.appliedReq, [job.id]: reqId },
      };
    }
    case "move-fail": {
      if (state.pending[action.id]?.reqId !== action.reqId) return state; // a newer move is in flight
      return { ...state, pending: without(state.pending, action.id) };
    }
    case "add":
      return { ...state, confirmed: [action.job, ...state.confirmed.filter((j) => j.id !== action.job.id)] };
    case "replace":
      return {
        ...state,
        confirmed: state.confirmed.map((j) => (j.id === action.job.id ? action.job : j)),
        pending: without(state.pending, action.job.id),
      };
    case "reminders": {
      const { job } = action;
      if (!state.confirmed.some((j) => j.id === job.id)) return state;
      return {
        ...state,
        confirmed: state.confirmed.map((j) =>
          j.id === job.id
            ? { ...j, follow_up_on: job.follow_up_on, interview_at: job.interview_at, interview_dismissed_at: job.interview_dismissed_at }
            : j,
        ),
      };
    }
    case "remove":
      return {
        confirmed: state.confirmed.filter((j) => j.id !== action.id),
        pending: without(state.pending, action.id),
        appliedReq: without(state.appliedReq, action.id),
      };
  }
}

/** The jobs as the user should see them right now (pending moves applied). */
export function visibleJobs(state: BoardState): TrackerJob[] {
  return state.confirmed.map((j) => {
    const p = state.pending[j.id];
    return p ? { ...j, status: p.status, status_changed_at: p.at } : j;
  });
}

/** Columns in board order, newest move first. */
export function groupByStatus(jobs: TrackerJob[]): Record<JobStatus, TrackerJob[]> {
  const groups = Object.fromEntries(JOB_STATUSES.map((s) => [s, [] as TrackerJob[]])) as Record<JobStatus, TrackerJob[]>;
  for (const j of jobs) groups[j.status].push(j);
  for (const s of JOB_STATUSES) {
    groups[s].sort((a, b) => Date.parse(b.status_changed_at) - Date.parse(a.status_changed_at) || b.created_at.localeCompare(a.created_at));
  }
  return groups;
}

export function boardStats(jobs: TrackerJob[]) {
  return {
    active: jobs.filter((j) => j.status !== "rejected").length,
    interview: jobs.filter((j) => j.status === "interview").length,
  };
}

// ---------- display helpers ----------
const DAY = 86_400_000;

/**
 * "Saved today", "Applied 5 days ago", "Interview 2 weeks ago"; rejected jobs say "Closed".
 * Uses elapsed 24h periods (not calendar days) so the server and the browser
 * render the same text whatever their time zones.
 */
export function relativeDate(status: JobStatus, iso: string, now: number): string {
  if (status === "rejected") return "Closed";
  const days = Math.max(0, Math.floor((now - Date.parse(iso)) / DAY));
  const plural = (n: number, unit: string) => `${n} ${unit}${n === 1 ? "" : "s"} ago`;
  const when =
    days === 0 ? "today"
    : days === 1 ? "yesterday"
    : days < 7 ? plural(days, "day")
    : days < 30 ? plural(Math.floor(days / 7), "week")
    : days < 365 ? plural(Math.floor(days / 30), "month")
    : plural(Math.floor(days / 365), "year");
  return `${STATUS_LABEL[status]} ${when}`;
}

/** Stable 0–3 tile style per job, so a card keeps its color. */
export function tileIndex(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h % 4;
}

export function initialOf(job: Pick<TrackerJob, "company" | "title">): string {
  return ((job.company || job.title).trim().charAt(0) || "?").toUpperCase();
}
