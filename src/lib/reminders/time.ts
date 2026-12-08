// Time-zone helpers for reminders. Pure, Intl-only (no dependency), safe on server and client.
// Moments are UTC ISO strings; calendar days are "YYYY-MM-DD" strings; tz is an IANA name.

export const FALLBACK_TZ = "UTC";
const DAY = 86_400_000;

const TZ_SHAPE = /^[A-Za-z][A-Za-z0-9_+-]*(\/[A-Za-z0-9_+-]+)*$/;

/** A real IANA zone name like "Asia/Beirut" or "UTC" (not an offset like "+03:00"). */
export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.length < 1 || tz.length > 64 || !TZ_SHAPE.test(tz)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export const safeTimeZone = (tz: unknown): string => (isValidTimeZone(tz) ? tz : FALLBACK_TZ);

// ---------- calendar days ----------
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** Days since the epoch for a "YYYY-MM-DD" string (calendar arithmetic, no time zone). */
function dayNumber(date: string): number {
  const m = DATE_RE.exec(date);
  if (!m) throw new RangeError(`Not a date: ${date}`);
  return Date.UTC(+m[1], +m[2] - 1, +m[3]) / DAY;
}

const pad = (n: number, w = 2) => String(n).padStart(w, "0");

function fromDayNumber(n: number): string {
  const d = new Date(n * DAY);
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** A real calendar date ("2026-02-30" is not). */
export function isDateString(s: unknown): s is string {
  if (typeof s !== "string" || !DATE_RE.test(s)) return false;
  return fromDayNumber(dayNumber(s)) === s;
}

export const addDays = (date: string, n: number): string => fromDayNumber(dayNumber(date) + n);

/** Whole calendar days from `from` to `to` (negative if `to` is earlier). */
export const daysBetween = (from: string, to: string): number => dayNumber(to) - dayNumber(from);

// ---------- wall clock in a zone ----------
type Wall = { year: number; month: number; day: number; hour: number; minute: number; second: number };

const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string): Intl.DateTimeFormat {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-US", {
      timeZone: tz,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
    formatters.set(tz, f);
  }
  return f;
}

function wallClock(tz: string, ms: number): Wall {
  const parts: Record<string, number> = {};
  for (const p of formatter(tz).formatToParts(ms)) if (p.type !== "literal") parts[p.type] = Number(p.value);
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute, second: parts.second };
}

const wallMs = (w: Wall) => Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second);

/** The zone's UTC offset at instant `ms`, in milliseconds (Beirut summer = +3h). */
function offsetAt(tz: string, ms: number): number {
  return wallMs(wallClock(tz, Math.floor(ms / 1000) * 1000)) - Math.floor(ms / 1000) * 1000;
}

const dateOf = (w: Wall) => `${pad(w.year, 4)}-${pad(w.month)}-${pad(w.day)}`;

/** Today's date in `tz` at instant `now`. */
export const todayIn = (tz: string, now: number): string => dateOf(wallClock(tz, now));

/** The calendar day an instant falls on in `tz`. */
export const dateIn = (tz: string, iso: string): string => dateOf(wallClock(tz, Date.parse(iso)));

// ---------- <input type="datetime-local"> <-> UTC ----------
const LOCAL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/**
 * "2026-12-15T14:00" typed by a user in `tz` -> UTC ISO string, or null if malformed.
 * A time skipped by a clock change moves forward (Beirut 29 Mar 00:30 -> 01:30), like browsers do;
 * a time that happens twice takes the earlier one.
 */
export function localInputToUtc(local: string, tz: string): string | null {
  const m = LOCAL_RE.exec(local);
  if (!m) return null;
  const [year, month, day, hour, minute] = [+m[1], +m[2], +m[3], +m[4], +m[5]];
  if (hour > 23 || minute > 59 || !isDateString(`${m[1]}-${m[2]}-${m[3]}`)) return null;
  const wall = Date.UTC(year, month - 1, day, hour, minute);

  // Offsets in force around this wall time (a transition can only sit between them).
  const before = offsetAt(tz, wall - DAY);
  const after = offsetAt(tz, wall + DAY);
  const matches = [...new Set([before, after])]
    .map((o) => wall - o)
    .filter((t) => wallMs(wallClock(tz, t)) === wall)
    .sort((a, b) => a - b);
  const t = matches.length ? matches[0] : wall - before; // in a gap: keep the pre-transition offset = shift forward
  return new Date(t).toISOString();
}

/** UTC ISO -> "2026-12-15T14:00" for a datetime-local input in `tz`. */
export function utcToLocalInput(iso: string, tz: string): string {
  const w = wallClock(tz, Date.parse(iso));
  return `${dateOf(w)}T${pad(w.hour)}:${pad(w.minute)}`;
}

// ---------- display ----------
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * When an interview is, in the user's zone:
 * "Tue 14:00" within the next 6 days (today included), "15 Dec 14:00" otherwise
 * (including past ones), with the year when it isn't this year.
 */
export function formatInterview(iso: string, tz: string, now: number): string {
  const w = wallClock(tz, Date.parse(iso));
  const date = dateOf(w);
  const today = todayIn(tz, now);
  const ahead = daysBetween(today, date);
  const time = `${pad(w.hour)}:${pad(w.minute)}`;
  if (ahead >= 0 && ahead <= 6) return `${WEEKDAYS[new Date(dayNumber(date) * DAY).getUTCDay()]} ${time}`;
  const year = w.year === Number(today.slice(0, 4)) ? "" : ` ${w.year}`;
  return `${w.day} ${MONTHS[w.month - 1]}${year} ${time}`;
}

/** "Tue 15 Dec" style label for a follow-up day. */
export function formatDay(date: string): string {
  const d = new Date(dayNumber(date) * DAY);
  return `${WEEKDAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}
