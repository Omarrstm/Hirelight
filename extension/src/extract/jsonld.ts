// schema.org JobPosting from <script type="application/ld+json">. Many job sites (LinkedIn's
// public pages, Greenhouse, Lever, Workday, Indeed, …) publish one for search engines.
import { decodeEntities, htmlToText } from "./text";

export type Fields = { title?: string; company?: string; location?: string; description?: string };

type Obj = Record<string, unknown>;
const isObj = (x: unknown): x is Obj => typeof x === "object" && x !== null && !Array.isArray(x);
const str = (x: unknown): string | undefined => (typeof x === "string" && x.trim() ? x.trim() : undefined);
const nameOf = (x: unknown): string | undefined => str(x) ?? (isObj(x) ? str(x.name) : undefined);

function isJobPosting(o: Obj): boolean {
  const t = o["@type"];
  return t === "JobPosting" || (Array.isArray(t) && t.includes("JobPosting"));
}

/** Depth-limited search through arrays and @graph. */
function findPosting(x: unknown, depth = 0): Obj | null {
  if (depth > 4) return null;
  if (Array.isArray(x)) {
    for (const item of x) {
      const hit = findPosting(item, depth + 1);
      if (hit) return hit;
    }
    return null;
  }
  if (!isObj(x)) return null;
  if (isJobPosting(x)) return x;
  return x["@graph"] ? findPosting(x["@graph"], depth + 1) : null;
}

function placeOf(loc: unknown): string | undefined {
  if (!isObj(loc)) return str(loc);
  const addr = loc.address;
  if (!isObj(addr)) return str(addr) ?? str(loc.name);
  const parts = [str(addr.addressLocality), str(addr.addressRegion), nameOf(addr.addressCountry)].filter(Boolean) as string[];
  return parts.length ? [...new Set(parts)].join(", ") : undefined;
}

export function locationOf(o: Obj): string | undefined {
  const raw = Array.isArray(o.jobLocation) ? o.jobLocation : o.jobLocation ? [o.jobLocation] : [];
  const places = [...new Set(raw.map(placeOf).filter(Boolean) as string[])];
  const remote = o.jobLocationType === "TELECOMMUTE";
  const shown = places.slice(0, 3).join("; ") + (places.length > 3 ? ` +${places.length - 3} more` : "");
  if (remote) return shown ? `Remote · ${shown}` : "Remote";
  return shown || undefined;
}

export function findJobPosting(doc: Document): Fields | null {
  for (const script of Array.from(doc.querySelectorAll('script[type="application/ld+json"]'))) {
    let data: unknown;
    try {
      data = JSON.parse(script.textContent ?? "");
    } catch {
      continue;
    }
    const o = findPosting(data);
    if (!o) continue;
    const title = str(o.title) ?? str(o.name);
    const company = nameOf(o.hiringOrganization);
    const description = str(o.description);
    return {
      title: title && decodeEntities(title),
      company: company && decodeEntities(company),
      location: locationOf(o),
      description: description && htmlToText(description),
    };
  }
  return null;
}
