import { dbToPartialDate, partialDateToDb } from "./dates";
import type { PartialDate, ProfileDraft, ProfileInput, ProfileInputParsed } from "./schema";

// ---------- form state (what the editor holds) ----------
export type ExperienceForm = {
  key: string; // stable React key
  id?: string; // DB id when the role already exists
  role: string;
  company: string;
  startYear: string;
  startMonth: string; // "" = year only
  endYear: string;
  endMonth: string;
  current: boolean;
  bullets: string[];
  /** The date text as written in the CV, shown when we couldn't read it. */
  startRaw: string | null;
  endRaw: string | null;
};

export type ProfileFormValues = {
  full_name: string;
  headline: string;
  email: string;
  location: string;
  languages: string[];
  skills: string[];
  experiences: ExperienceForm[];
};

export type SavedExperienceRow = {
  id: string;
  role: string;
  company: string;
  start_date: string | null;
  start_precision: string | null;
  end_date: string | null;
  end_precision: string | null;
  bullets: string[];
};

let keySeq = 0;
export const newKey = () => `exp-${Date.now().toString(36)}-${(keySeq++).toString(36)}`;

const split = (d: PartialDate | null) => ({ year: d ? d.slice(0, 4) : "", month: d && d.length === 7 ? d.slice(5, 7) : "" });

export function emptyExperience(): ExperienceForm {
  return {
    key: newKey(), role: "", company: "", startYear: "", startMonth: "", endYear: "", endMonth: "",
    current: false, bullets: [""], startRaw: null, endRaw: null,
  };
}

export function formFromSaved(
  profile: { full_name: string | null; headline: string | null; email: string | null; location: string | null; languages: string[] | null },
  experiences: SavedExperienceRow[],
  skills: string[],
): ProfileFormValues {
  return {
    full_name: profile.full_name ?? "",
    headline: profile.headline ?? "",
    email: profile.email ?? "",
    location: profile.location ?? "",
    languages: profile.languages ?? [],
    skills,
    experiences: experiences.map((e) => {
      const s = split(dbToPartialDate(e.start_date, e.start_precision));
      const en = split(dbToPartialDate(e.end_date, e.end_precision));
      return {
        key: newKey(), id: e.id, role: e.role, company: e.company,
        startYear: s.year, startMonth: s.month, endYear: en.year, endMonth: en.month,
        current: e.end_date === null, bullets: e.bullets, startRaw: null, endRaw: null,
      };
    }),
  };
}

/** A fresh CV draft replaces everything, so no experience keeps an id. */
export function formFromDraft(d: ProfileDraft): ProfileFormValues {
  return {
    full_name: d.full_name ?? "",
    headline: d.headline ?? "",
    email: d.email ?? "",
    location: d.location ?? "",
    languages: d.languages,
    skills: d.skills,
    experiences: d.experiences.map((e) => {
      const s = split(e.start);
      const en = split(e.end);
      return {
        key: newKey(), role: e.role, company: e.company,
        startYear: s.year, startMonth: s.month, endYear: en.year, endMonth: en.month,
        current: e.current, bullets: e.bullets.length ? e.bullets : [""],
        startRaw: e.start ? null : e.start_raw,
        endRaw: e.end || e.current ? null : e.end_raw,
      };
    }),
  };
}

const joinDate = (year: string, month: string): PartialDate | null => {
  const y = year.trim();
  if (!y) return null;
  return (month ? `${y}-${month}` : y) as PartialDate;
};

export function formToInput(v: ProfileFormValues, cvPath: string | null): ProfileInput {
  return {
    full_name: v.full_name,
    headline: v.headline,
    email: v.email.trim(),
    location: v.location,
    languages: v.languages,
    skills: v.skills,
    cv_path: cvPath,
    experiences: v.experiences.map((e) => ({
      ...(e.id ? { id: e.id } : {}),
      role: e.role.trim(),
      company: e.company.trim(),
      start: joinDate(e.startYear, e.startMonth),
      end: e.current ? null : joinDate(e.endYear, e.endMonth),
      bullets: e.bullets.map((b) => b.trim()).filter(Boolean),
    })),
  };
}

/** Validated input -> the jsonb that public.save_profile expects. */
export function toSaveProfilePayload(p: ProfileInputParsed) {
  return {
    full_name: p.full_name,
    headline: p.headline,
    email: p.email,
    location: p.location,
    languages: p.languages,
    skills: p.skills,
    cv_path: p.cv_path,
    experiences: p.experiences.map((e) => {
      const s = partialDateToDb(e.start);
      const en = partialDateToDb(e.end);
      return {
        ...(e.id ? { id: e.id } : {}),
        role: e.role,
        company: e.company,
        start_date: s.date,
        start_precision: s.precision,
        end_date: en.date,
        end_precision: en.precision,
        bullets: e.bullets,
      };
    }),
  };
}
