// CORS for /api/extension/*: only the Hirelight extension's own origin, listed in
// EXTENSION_ORIGINS (comma-separated, e.g. "chrome-extension://abcdefghijklmnopabcdefghijklmnop").
// This keeps other websites' scripts from calling the API from a user's browser. It is not
// the security boundary (any non-browser client can send any Origin); the token is.

export function allowedOrigins(env: string | undefined = process.env.EXTENSION_ORIGINS): Set<string> {
  return new Set(
    (env ?? "")
      .split(",")
      .map((s) => s.trim().replace(/\/+$/, ""))
      .filter((s) => /^chrome-extension:\/\/[a-p]{32}$/.test(s)),
  );
}

/** The allowed extension IDs ("abcdefghijklmnopabcdefghijklmnop"), from the same setting. */
export function allowedExtensionIds(env?: string): Set<string> {
  return new Set([...allowedOrigins(env)].map((o) => o.slice("chrome-extension://".length)));
}

/** Only our own extensions may receive a token from /connect-extension. */
export const isAllowedExtensionId = (ext: unknown, env?: string): ext is string =>
  typeof ext === "string" && /^[a-p]{32}$/.test(ext) && allowedExtensionIds(env).has(ext);

/** The request's Origin if it is allowed, else null. */
export function allowedOrigin(request: Request, env?: string): string | null {
  const origin = request.headers.get("origin");
  return origin && allowedOrigins(env).has(origin) ? origin : null;
}

export function corsHeaders(origin: string): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}
