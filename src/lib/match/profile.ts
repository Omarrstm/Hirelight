import { dbToPartialDate } from "@/lib/cv/dates";
import type { PartialDate } from "@/lib/cv/schema";
import type { MatchExperience, MatchProfile } from "./schema";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const show = (d: PartialDate | null) => (d ? (d.length === 4 ? d : `${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`) : null);

/** "Mar 2022 – Present", "2018 – 2018", or null when there are no dates. */
export function formatPeriod(
  start: { date: string | null; precision: string | null },
  end: { date: string | null; precision: string | null },
): string | null {
  const s = show(dbToPartialDate(start.date, start.precision));
  const e = show(dbToPartialDate(end.date, end.precision));
  if (!s && !e) return null;
  return `${s ?? "?"} – ${e ?? "Present"}`;
}

export type ExperienceRow = {
  id: string;
  role: string;
  company: string;
  start_date: string | null;
  start_precision: string | null;
  end_date: string | null;
  end_precision: string | null;
  bullets: string[] | null;
};

export function toMatchProfile(rows: ExperienceRow[], skills: string[]): MatchProfile {
  const experiences: MatchExperience[] = rows.map((r) => ({
    id: r.id,
    role: r.role,
    company: r.company,
    period: formatPeriod(
      { date: r.start_date, precision: r.start_precision },
      { date: r.end_date, precision: r.end_precision },
    ),
    bullets: r.bullets ?? [], // not filtered: positions must match the DB array (bullet N)
  }));
  return { skills, experiences };
}
