import { linkedInJobId, normalizeJobUrl } from "../../../src/lib/jobs/normalize-url";
import { parseGeneric } from "./generic";
import { findJobPosting, type Fields } from "./jsonld";
import { parseLinkedIn } from "./linkedin";
import { clip, cleanText, LIMITS } from "./text";

/** Where the description came from, so the popup can say so. */
export type Source = "selection" | "linkedin" | "structured" | "page";

export type Extracted = {
  title: string;
  company: string;
  location: string;
  url: string;
  post_text: string;
  source: Source;
  /** the description was longer than 20,000 characters and was cut */
  truncated: boolean;
};

const pickFirst = (...xs: (string | undefined)[]) => xs.find((x) => x && x.trim())?.trim() ?? "";

/**
 * Read the job from the page the user is looking at. Priority per field:
 * LinkedIn's own layout (on LinkedIn job pages) > schema.org JobPosting > the generic page read.
 * A text selection, if the user made one, always wins for the description.
 */
export function extractJob(doc: Document, pageUrl: string, selection = ""): Extracted {
  let u: URL | null = null;
  try {
    u = new URL(pageUrl);
  } catch {
    // keep null
  }
  const li: Fields = u && linkedInJobId(u) ? parseLinkedIn(doc) : {};
  const ld: Fields = findJobPosting(doc) ?? {};
  const gen = parseGeneric(doc);

  const selected = cleanText(selection);
  const [source, description]: [Source, string] = selected
    ? ["selection", selected]
    : li.description
      ? ["linkedin", li.description]
      : ld.description
        ? ["structured", ld.description]
        : ["page", gen.description ?? ""];

  const post = clip(description, LIMITS.post_text);
  return {
    title: clip(pickFirst(li.title, ld.title, gen.title), LIMITS.title).text,
    company: clip(pickFirst(li.company, ld.company, gen.company), LIMITS.company).text,
    location: clip(pickFirst(li.location, ld.location), LIMITS.location).text,
    url: normalizeJobUrl(pageUrl) ?? "",
    post_text: post.text,
    source,
    truncated: post.cut,
  };
}
