// Shared by the app and the browser extension (extension/ imports this file), so it must stay
// dependency-free. Turns a job page's address into one stable form, so the same post saved
// twice has the same `jobs.url` and the duplicate check can find it.

export const MAX_URL_LENGTH = 2048;

// Click and campaign trackers that never change which page you're on.
const TRACKING_PARAMS = new Set([
  "gclid", "dclid", "fbclid", "msclkid", "yclid", "twclid", "li_fat_id",
  "mc_cid", "mc_eid", "_hsenc", "_hsmi", "igshid",
  "trk", "trkinfo", "refid", "trackingid", "lipi", "eby", "ebp",
]);

const isLinkedIn = (host: string) => host === "linkedin.com" || host.endsWith(".linkedin.com");

/** LinkedIn's job id from a job view or search page, if there is one. */
export function linkedInJobId(u: URL): string | null {
  if (!isLinkedIn(u.hostname)) return null;
  // /jobs/view/4123456789/ and /jobs/view/frontend-engineer-at-acme-4123456789
  const view = u.pathname.match(/^\/(?:comm\/)?jobs\/view\/(?:[^/]*-)?(\d{5,})(?:\/|$)/);
  if (view) return view[1];
  const current = u.searchParams.get("currentJobId");
  return current && /^\d{5,}$/.test(current) ? current : null;
}

/**
 * The normalized form of a job page address, or null if it isn't an http(s) URL that fits.
 * - LinkedIn job views and search pages with a selected job -> https://www.linkedin.com/jobs/view/<id>/
 * - anything else: no #fragment, no login info, no tracking parameters, the rest sorted,
 *   no trailing slash.
 */
export function normalizeJobUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;

  const liId = linkedInJobId(u);
  if (liId) return `https://www.linkedin.com/jobs/view/${liId}/`;

  u.hash = "";
  u.username = "";
  u.password = "";
  const kept = [...u.searchParams.entries()].filter(([k]) => {
    const key = k.toLowerCase();
    return !key.startsWith("utm_") && !TRACKING_PARAMS.has(key);
  });
  kept.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  u.search = new URLSearchParams(kept).toString();
  if (u.pathname.length > 1 && u.pathname.endsWith("/")) u.pathname = u.pathname.replace(/\/+$/, "") || "/";

  const out = u.toString();
  return out.length <= MAX_URL_LENGTH ? out : null;
}
