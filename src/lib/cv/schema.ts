import { z } from "zod";

// ---------------------------------------------------------------------------
// 1. What Claude must return (sent as output_config.format).
//    Kept plain on purpose: structured outputs constrain the SHAPE. The stricter
//    rules live in CvExtraction below and run on our server.
// ---------------------------------------------------------------------------
export const CvExtractionApi = z.strictObject({
  full_name: z.string().nullable(),
  headline: z.string().nullable(),
  email: z.string().nullable(),
  location: z.string().nullable(),
  languages: z.array(z.string()),
  experiences: z.array(
    z.strictObject({
      role: z.string(),
      company: z.string(),
      start_date: z.string().nullable(), // exactly as written, e.g. "Mar 2021"
      end_date: z.string().nullable(), // exactly as written, e.g. "Present"
      bullets: z.array(z.string()),
    }),
  ),
  skills: z.array(z.string()),
});

// ---------------------------------------------------------------------------
// 2. Server-side validation of Claude's output. Same shape, tighter rules.
//    Anything that fails here is rejected as a failed parse.
// ---------------------------------------------------------------------------
const req = (max: number) => z.string().trim().min(1).max(max);

export const CvExtraction = z.strictObject({
  full_name: req(120).nullable(),
  headline: req(200).nullable(),
  email: z.email().max(254).nullable(),
  location: req(120).nullable(),
  languages: z.array(req(60)).max(20),
  experiences: z
    .array(
      z.strictObject({
        role: req(150),
        company: req(150),
        start_date: req(40).nullable(),
        end_date: req(40).nullable(),
        bullets: z.array(req(1000)).max(30),
      }),
    )
    .max(40),
  skills: z.array(req(60)).max(100),
});
export type CvExtraction = z.infer<typeof CvExtraction>;

// ---------------------------------------------------------------------------
// 3. Partial dates used by the form and the DB: "YYYY" (year precision) or
//    "YYYY-MM" (month precision). Never a made-up month or day.
// ---------------------------------------------------------------------------
export const PartialDate = z
  .string()
  .regex(/^(19[5-9]\d|20\d\d)(-(0[1-9]|1[0-2]))?$/, "Use a year, or a year and month");
export type PartialDate = z.infer<typeof PartialDate>;

/** Compare two partial dates; a year-only date overlaps every month of that year. */
export function partialDateOrderOk(start: string | null, end: string | null): boolean {
  if (!start || !end) return true;
  if (start.length === 4 || end.length === 4) return end.slice(0, 4) >= start.slice(0, 4);
  return end >= start;
}

// ---------------------------------------------------------------------------
// 4. Draft sent from the parse route to the form (after grounding + date parsing).
// ---------------------------------------------------------------------------
export type DraftExperience = {
  role: string;
  company: string;
  start: PartialDate | null;
  end: PartialDate | null; // null + current=true -> still there
  current: boolean;
  bullets: string[];
  start_raw: string | null; // the date text exactly as in the CV
  end_raw: string | null;
};
export type ProfileDraft = {
  full_name: string | null;
  headline: string | null;
  email: string | null;
  location: string | null;
  languages: string[];
  experiences: DraftExperience[];
  skills: string[];
};

// ---------------------------------------------------------------------------
// 5. What the "Save profile" action accepts from the form.
// ---------------------------------------------------------------------------
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .transform((v) => (v ? v : null));

const uniqueCaseInsensitive = (list: string[]) =>
  new Set(list.map((s) => s.toLowerCase())).size === list.length;

export const ExperienceInput = z
  .strictObject({
    id: z.uuid().optional(),
    role: req(150),
    company: req(150),
    start: PartialDate.nullable(),
    end: PartialDate.nullable(), // null = current (DB convention)
    bullets: z.array(req(1000)).max(30),
  })
  .refine((e) => partialDateOrderOk(e.start, e.end), {
    message: "End date is before the start date",
    path: ["end"],
  });

export const ProfileInput = z.strictObject({
  full_name: optional(120),
  headline: optional(200),
  email: z
    .union([z.literal(""), z.email().max(254)])
    .nullable()
    .transform((v) => (v ? v : null)),
  location: optional(120),
  languages: z.array(req(60)).max(20).refine(uniqueCaseInsensitive, "Duplicate language"),
  experiences: z.array(ExperienceInput).max(40),
  skills: z.array(req(60)).max(100).refine(uniqueCaseInsensitive, "Duplicate skill"),
  cv_path: z.string().max(300).nullable(),
});
export type ProfileInput = z.input<typeof ProfileInput>;
export type ProfileInputParsed = z.output<typeof ProfileInput>;
