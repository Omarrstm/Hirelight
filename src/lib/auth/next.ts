// Where to go after logging in (?next=…). Only a path on this site is accepted, never another
// site: "//evil.com", "/\evil.com", "https://…", "javascript:…" and control characters are refused.

const BASE = "http://hirelight.invalid";

export function safeNext(raw: string | null | undefined): string | null {
  if (typeof raw !== "string" || raw.length > 2000) return null;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\") || /[\u0000-\u001f\u007f]/.test(raw)) return null;
  let u: URL;
  try {
    u = new URL(raw, BASE);
  } catch {
    return null;
  }
  if (u.origin !== BASE) return null;
  return `${u.pathname}${u.search}${u.hash}`;
}

/** "/login?next=…" (or "/signup?next=…") for a path on this site. */
export const withNext = (page: "/login" | "/signup", next: string | null) => (next ? `${page}?next=${encodeURIComponent(next)}` : page);
