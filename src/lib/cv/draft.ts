import { parseCvDate } from "./dates";
import type { CvExtraction, DraftExperience, ProfileDraft } from "./schema";

/** Grounded extraction -> form draft. Dates are parsed here, in code, never by the model. */
export function toProfileDraft(x: CvExtraction): ProfileDraft {
  const dedupe = (list: string[]) => {
    const seen = new Set<string>();
    return list.filter((v) => {
      const k = v.toLowerCase();
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  };

  const experiences: DraftExperience[] = x.experiences.map((e) => {
    const start = parseCvDate(e.start_date);
    const end = parseCvDate(e.end_date);
    return {
      role: e.role,
      company: e.company,
      start: start.kind === "date" ? start.value : null,
      end: end.kind === "date" ? end.value : null,
      current: end.kind === "present",
      bullets: e.bullets,
      start_raw: e.start_date,
      end_raw: e.end_date,
    };
  });

  return {
    full_name: x.full_name,
    headline: x.headline,
    email: x.email,
    location: x.location,
    languages: dedupe(x.languages),
    experiences,
    skills: dedupe(x.skills),
  };
}
