// LinkedIn job pages, read from the page the user already has open (no requests to LinkedIn).
// Covers /jobs/view/<id> and the detail pane of /jobs/search(-results) and /jobs/collections
// (?currentJobId=<id>), signed in, in both the older class-named layout and the 2026 layout
// with hashed classes (parseLinkedIn2026), plus the public (signed-out) job page.
// LinkedIn renames classes often, so every field has several selectors, then JSON-LD and the
// page title as fallbacks, and the user can fix anything in the popup before saving.
import type { Fields } from "./jsonld";
import { elementText, first, lineText } from "./text";

const DETAIL_PANE = [
  ".jobs-search__job-details--container",
  ".jobs-search__job-details",
  ".job-view-layout",
  ".jobs-details",
  ".scaffold-layout__detail",
];

const TITLE = [
  ".job-details-jobs-unified-top-card__job-title h1",
  ".job-details-jobs-unified-top-card__job-title",
  ".jobs-unified-top-card__job-title",
  ".t-24.job-details-jobs-unified-top-card__job-title",
  "h1.top-card-layout__title", // public page
  ".top-card-layout__title",
  "h1.t-24",
];

const COMPANY = [
  ".job-details-jobs-unified-top-card__company-name a",
  ".job-details-jobs-unified-top-card__company-name",
  ".jobs-unified-top-card__company-name a",
  ".jobs-unified-top-card__company-name",
  "a.topcard__org-name-link", // public page
  ".topcard__org-name-link",
  ".topcard__flavor a",
];

const LOCATION = [
  ".job-details-jobs-unified-top-card__primary-description-container .tvm__text",
  ".job-details-jobs-unified-top-card__tertiary-description-container .tvm__text",
  ".job-details-jobs-unified-top-card__primary-description-without-tagline",
  ".job-details-jobs-unified-top-card__bullet",
  ".jobs-unified-top-card__bullet",
  ".topcard__flavor--bullet", // public page
];

const DESCRIPTION = [
  "#job-details",
  ".jobs-description__content .jobs-box__html-content",
  ".jobs-description-content__text",
  ".jobs-description__content",
  ".show-more-less-html__markup", // public page
  ".description__text",
];

/** "Istanbul, Türkiye · 2 weeks ago · Over 100 applicants" -> "Istanbul, Türkiye". */
export const firstSegment = (s: string): string => s.split("·")[0].trim();

/** "Frontend Engineer | Acme | LinkedIn" -> title + company. */
export function fromDocumentTitle(title: string): Fields {
  const parts = title.replace(/^\(\d+\)\s*/, "").split(" | ").map((s) => s.trim()).filter(Boolean);
  if (parts.length >= 3 && /^LinkedIn$/i.test(parts[parts.length - 1])) return { title: parts[0], company: parts[1] };
  // public page: "Acme hiring Frontend Engineer in Istanbul, Türkiye | LinkedIn"
  const m = title.match(/^(.+?) hiring (.+?) in (.+?) \| LinkedIn$/);
  if (m) return { company: m[1].trim(), title: m[2].trim(), location: m[3].trim() };
  return {};
}

// ---------- 2026 layout (/jobs/view/<id>/ and /jobs/search-results/?currentJobId=<id>) ----------
// Class names are hashed per build ("mqxjsm …"), so this reads stable attributes and the
// top card's order instead: the company link (aria-label "Company, <name>."), then a <p> with
// the title (a link to /jobs/view/<id>/ on search pages, plain text on the job page), then a
// <p> "Place · 3 hours ago · 17 people clicked apply". The description is the first
// data-testid="expandable-text-box" outside "About the company".

const ABOUT_COMPANY = "[id^='JobDetails_AboutTheCompany']";
const WORKPLACE = new Set(["Remote", "Hybrid", "On-site"]);

function companyLink(doc: Document): Element | null {
  return [...doc.querySelectorAll("a[aria-label^='Company, ']")].find((a) => !a.closest(ABOUT_COMPANY)) ?? null;
}

/** Title and location <p>s of the top card around the company link (climbs a few levels at most). */
function topCard(link: Element, company: string | undefined): { card: Element; title?: string; location?: string } | null {
  let anc: Element | null = link.parentElement;
  for (let i = 0; anc && i < 8; i++, anc = anc.parentElement) {
    // While the panel renders, the company name can briefly sit in a <p> outside its link: never take it as the title.
    const ps = [...anc.querySelectorAll("p")].filter((p) => !link.contains(p) && lineText(p) && lineText(p) !== company);
    const t = ps.findIndex((p) => !p.textContent!.includes("·"));
    if (t === -1) continue;
    const loc = ps.slice(t + 1).find((p) => p.textContent!.includes("·"));
    if (loc) return { card: anc, title: lineText(ps[t]), location: firstSegment(lineText(loc)) || undefined };
  }
  return null;
}

/** "Remote" / "Hybrid" / "On-site" from the job's chips, next to the top card. */
function workplace(card: Element): string | undefined {
  const scope = card.parentElement ?? card;
  return [...scope.querySelectorAll("a span, button span")].map(lineText).find((s) => WORKPLACE.has(s));
}

export function parseLinkedIn2026(doc: Document): Fields {
  const link = companyLink(doc);
  const company = link?.getAttribute("aria-label")?.replace(/^Company,\s*/, "").replace(/\.$/, "").trim() || lineText(link) || undefined;
  const card = link ? topCard(link, company) : null;

  let location = card?.location;
  const where = card && workplace(card.card);
  if (location && where && !location.toLowerCase().includes(where.toLowerCase())) location = `${location} (${where})`;

  const box = [...doc.querySelectorAll("[data-testid='expandable-text-box']")].find((b) => !b.closest(ABOUT_COMPANY));
  return { title: card?.title, company, location, description: elementText(box) || undefined };
}

// ---------- all layouts ----------

export function parseLinkedIn(doc: Document): Fields {
  const scope: ParentNode = first(doc, DETAIL_PANE) ?? doc;
  const pick = (sels: readonly string[]) => lineText(first(scope, sels) ?? first(doc, sels)) || undefined;

  const location = pick(LOCATION);
  const descEl = first(scope, DESCRIPTION) ?? first(doc, DESCRIPTION);
  const description = elementText(descEl).replace(/^About the job\s*/i, "") || undefined;

  const now = parseLinkedIn2026(doc);
  const fromTitle = fromDocumentTitle(doc.title);
  return {
    title: pick(TITLE) ?? now.title ?? fromTitle.title,
    company: pick(COMPANY) ?? now.company ?? fromTitle.company,
    location: (location && firstSegment(location)) || now.location || fromTitle.location,
    description: description ?? now.description,
  };
}
