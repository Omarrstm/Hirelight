// Disconnect: revoke the token on the server, then forget it here, whatever the server says.

export type RevokeResult = "revoked" | "not_active" | "unreachable";

export type DisconnectDeps = {
  getToken: () => Promise<string | null>;
  clearToken: () => Promise<void>;
  revoke: (token: string) => Promise<RevokeResult>;
};

/** What the connect view says afterwards. */
export async function disconnect(d: DisconnectDeps): Promise<{ message: string; warn: boolean }> {
  const token = await d.getToken();
  let result: RevokeResult = "not_active";
  if (token) {
    try {
      result = await d.revoke(token);
    } catch {
      result = "unreachable";
    }
  }
  await d.clearToken(); // always: the user asked to disconnect this browser
  if (result === "unreachable") {
    return {
      message: "Disconnected here, but we couldn't reach Hirelight to revoke the token. Revoke it in Hirelight settings.",
      warn: true,
    };
  }
  return { message: "Disconnected. The extension can no longer add jobs to your tracker.", warn: false };
}

/** DELETE /api/extension/token with the token itself as proof. */
export async function revokeToken(baseUrl: string, token: string, fetchFn: typeof fetch = fetch): Promise<RevokeResult> {
  try {
    const res = await fetchFn(`${baseUrl}/api/extension/token`, {
      method: "DELETE",
      headers: { Authorization: `Bearer ${token}` },
      credentials: "omit",
      cache: "no-store",
    });
    if (res.status === 204) return "revoked";
    if (res.status === 401) return "not_active"; // already revoked (e.g. in Settings)
    return "unreachable";
  } catch {
    return "unreachable";
  }
}
