import { z } from "zod";

/** A token as the settings page lists it. The hash is never read back. */
export type ExtensionTokenRow = {
  id: string;
  name: string;
  prefix: string;
  created_at: string;
  last_used_at: string | null;
};

export const TOKEN_LIST_COLUMNS = "id, name, prefix, created_at, last_used_at";

/** Same as app_config.extension_max_tokens (default). The database enforces the real limit; this only shapes the page. */
export const MAX_ACTIVE_TOKENS = 5;

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** "Never used", "Used just now", "Used 5 minutes ago", "Used 3 days ago", "Used on 2 Mar 2026". */
export function lastUsedLabel(iso: string | null, now: number): string {
  if (!iso) return "Never used";
  const ago = Math.max(0, now - Date.parse(iso));
  const plural = (n: number, unit: string) => `Used ${n} ${unit}${n === 1 ? "" : "s"} ago`;
  if (ago < MINUTE) return "Used just now";
  if (ago < HOUR) return plural(Math.floor(ago / MINUTE), "minute");
  if (ago < DAY) return plural(Math.floor(ago / HOUR), "hour");
  if (ago < 30 * DAY) return plural(Math.floor(ago / DAY), "day");
  return `Used on ${shortDate(iso)}`;
}

/** "2 Mar 2026" (UTC, so server and browser agree). */
export const shortDate = (iso: string) =>
  new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(iso));

export const TokenName = z
  .string()
  .trim()
  .min(1, "Give the token a name, like “Chrome on my laptop”")
  .max(60, "Token names can be at most 60 characters");
