import { z } from "zod";
import { MAX_URL_LENGTH, normalizeJobUrl } from "@/lib/jobs/normalize-url";

// What the extension sends. Same limits as the jobs table (0003, 0008).
// Unknown fields (user_id, status, …) are rejected, not ignored.

const optionalText = (max: number, label: string) =>
  z
    .string()
    .max(max, `${label} can be at most ${max.toLocaleString("en")} characters`)
    .nullish()
    .transform((s) => {
      const t = s?.trim();
      return t ? t : null;
    });

export const ExtensionJob = z
  .object({
    title: z.string().trim().min(1, "Add a job title").max(200, "Job title can be at most 200 characters"),
    company: optionalText(200, "Company"),
    location: optionalText(200, "Location"),
    url: z
      .string()
      .max(MAX_URL_LENGTH, "The page address is too long")
      .transform((s, ctx) => {
        const url = normalizeJobUrl(s);
        if (!url) {
          ctx.addIssue({ code: "custom", message: "Only http and https pages can be saved" });
          return z.NEVER;
        }
        return url;
      }),
    post_text: optionalText(20_000, "Job description"),
  })
  .strict();
export type ExtensionJob = z.output<typeof ExtensionJob>;

/** Request bodies above this are refused before parsing (20k chars of text is ~80 KB worst case in UTF-8). */
export const MAX_BODY_BYTES = 96 * 1024;
