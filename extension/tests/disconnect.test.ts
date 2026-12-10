import { describe, expect, it, vi } from "vitest";
import { disconnect, revokeToken } from "../src/popup/disconnect";

const BASE = "https://hirelight.test";
const TOKEN = `hle_${"A".repeat(43)}`;

function deps(revoke: (t: string) => Promise<"revoked" | "not_active" | "unreachable">, token: string | null = TOKEN) {
  const order: string[] = [];
  const d = {
    order,
    getToken: vi.fn(async () => token),
    clearToken: vi.fn(async () => {
      order.push("clear");
    }),
    revoke: vi.fn(async (t: string) => {
      order.push("revoke");
      return revoke(t);
    }),
  };
  return d;
}

describe("disconnect", () => {
  it("revokes the token on the server first, then forgets it", async () => {
    const d = deps(async () => "revoked");
    expect(await disconnect(d)).toEqual({ message: expect.stringMatching(/^Disconnected\./), warn: false });
    expect(d.revoke).toHaveBeenCalledWith(TOKEN);
    expect(d.order).toEqual(["revoke", "clear"]);
  });

  it("an already-revoked token (e.g. in Settings) still disconnects quietly", async () => {
    const d = deps(async () => "not_active");
    expect((await disconnect(d)).warn).toBe(false);
    expect(d.clearToken).toHaveBeenCalled();
  });

  it("still forgets the token when Hirelight can't be reached, and says to revoke it in Settings", async () => {
    for (const fail of [async () => "unreachable" as const, async () => { throw new Error("offline"); }]) {
      const d = deps(fail);
      expect(await disconnect(d)).toEqual({ message: expect.stringMatching(/Revoke it in Hirelight settings/), warn: true });
      expect(d.clearToken).toHaveBeenCalled();
    }
  });

  it("with no token there is nothing to revoke", async () => {
    const d = deps(async () => "revoked", null);
    await disconnect(d);
    expect(d.revoke).not.toHaveBeenCalled();
    expect(d.clearToken).toHaveBeenCalled();
  });
});

describe("revokeToken", () => {
  const reply = (status: number) => vi.fn(async () => new Response(status === 204 ? null : "{}", { status })) as unknown as typeof fetch;

  it("sends DELETE with the token as a Bearer header and no cookies", async () => {
    const f = reply(204);
    expect(await revokeToken(BASE, TOKEN, f)).toBe("revoked");
    const [url, init] = (f as unknown as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/extension/token`);
    expect(init.method).toBe("DELETE");
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
    expect(init.credentials).toBe("omit");
  });

  it.each([
    [401, "not_active"],
    [403, "unreachable"],
    [500, "unreachable"],
  ])("HTTP %i -> %s", async (status, want) => {
    expect(await revokeToken(BASE, TOKEN, reply(status))).toBe(want);
  });

  it("a network error is unreachable", async () => {
    const f = vi.fn(async () => {
      throw new TypeError("Failed to fetch");
    }) as unknown as typeof fetch;
    expect(await revokeToken(BASE, TOKEN, f)).toBe("unreachable");
  });
});
