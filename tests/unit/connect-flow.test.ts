import { describe, expect, it, vi } from "vitest";
import { cancel, connect, NOT_REACHED, sendToExtension, STALE, type Deps } from "@/lib/extension/connect-flow";
import { MSG_CANCEL, MSG_CONNECT } from "@/lib/extension/connect-protocol";

// The /connect-extension page's rules: a token that didn't reach the extension is revoked,
// "replace" only happens when asked, and Cancel creates nothing.

const NONCE = "N".repeat(43);
const TOKEN = `hle_${"A".repeat(43)}`;
const TOKEN_ID = "3d2c1b0a-9f8e-4d7c-8b6a-5f4e3d2c1b0a";

function deps(over: Partial<Deps> = {}) {
  const d = {
    allow: vi.fn(async () => ({ ok: true as const, token: TOKEN, tokenId: TOKEN_ID })),
    revoke: vi.fn(async () => ({ ok: true })),
    send: vi.fn(async () => ({ ok: true as const })),
    ...over,
  };
  return d as typeof d & Deps;
}

describe("connect", () => {
  it("creates a token, hands it to the extension with the nonce, and keeps it when accepted", async () => {
    const d = deps();
    expect(await connect(NONCE, false, d)).toEqual({ state: "connected" });
    expect(d.allow).toHaveBeenCalledWith(false);
    expect(d.send).toHaveBeenCalledWith({ type: MSG_CONNECT, nonce: NONCE, token: TOKEN });
    expect(d.revoke).not.toHaveBeenCalled();
  });

  it.each([
    [{ ok: false, reason: "bad_nonce" }, STALE],
    [{ ok: false, reason: "expired" }, STALE],
    [{ ok: false, reason: "bad_sender" }, NOT_REACHED],
    [{ ok: false, reason: "bad_token" }, NOT_REACHED],
    [null, NOT_REACHED], // not installed / no answer
  ])("revokes the new token when the extension answers %j", async (reply, message) => {
    const d = deps({ send: vi.fn(async () => reply) as Deps["send"] });
    expect(await connect(NONCE, false, d)).toEqual({ state: "error", message });
    expect(d.revoke).toHaveBeenCalledWith(TOKEN_ID);
  });

  it("revokes when sending throws", async () => {
    const d = deps({ send: vi.fn(async () => { throw new Error("boom"); }) as Deps["send"] });
    expect((await connect(NONCE, false, d)).state).toBe("error");
    expect(d.revoke).toHaveBeenCalledWith(TOKEN_ID);
  });

  it("at the limit, nothing is sent or revoked: the page asks first", async () => {
    const d = deps({ allow: vi.fn(async () => ({ ok: false as const, code: "limit" as const })) });
    expect(await connect(NONCE, false, d)).toEqual({ state: "limit" });
    expect(d.send).not.toHaveBeenCalled();
    expect(d.revoke).not.toHaveBeenCalled();
  });

  it("passes 'replace the oldest' through only when the user chose it", async () => {
    const d = deps();
    await connect(NONCE, true, d);
    expect(d.allow).toHaveBeenCalledWith(true);
  });

  it("shows the server's message when creating fails", async () => {
    const d = deps({ allow: vi.fn(async () => ({ ok: false as const, code: "error" as const, message: "Session expired" })) });
    expect(await connect(NONCE, false, d)).toEqual({ state: "error", message: "Session expired" });
    expect(d.send).not.toHaveBeenCalled();
  });
});

describe("cancel", () => {
  it("tells the extension to forget the nonce and creates nothing", async () => {
    const d = deps();
    await cancel(NONCE, d.send);
    expect(d.send).toHaveBeenCalledWith({ type: MSG_CANCEL, nonce: NONCE });
    expect(d.allow).not.toHaveBeenCalled();
  });

  it("doesn't throw when the extension can't be reached", async () => {
    await expect(cancel(NONCE, async () => { throw new Error("gone"); })).resolves.toBeUndefined();
  });
});

describe("sendToExtension", () => {
  const msg = { type: MSG_CONNECT, nonce: NONCE, token: TOKEN } as const;

  it("is null when no extension exposes chrome.runtime to this page", async () => {
    expect(await sendToExtension("a".repeat(32), msg, {})).toBeNull();
  });

  it("sends to the given extension ID and returns its reply", async () => {
    const sendMessage = vi.fn((_id: string, _m: unknown, cb: (r: unknown) => void) => cb({ ok: true }));
    expect(await sendToExtension("a".repeat(32), msg, { sendMessage })).toEqual({ ok: true });
    expect(sendMessage.mock.calls[0][0]).toBe("a".repeat(32));
    expect(sendMessage.mock.calls[0][1]).toEqual(msg);
  });

  it("is null for an empty or odd reply (e.g. lastError), or no reply in time", async () => {
    expect(await sendToExtension("a".repeat(32), msg, { sendMessage: (_i, _m, cb) => cb(undefined) })).toBeNull();
    expect(await sendToExtension("a".repeat(32), msg, { sendMessage: (_i, _m, cb) => cb("yes") })).toBeNull();
    expect(await sendToExtension("a".repeat(32), msg, { sendMessage: () => {} }, 10)).toBeNull();
    expect(await sendToExtension("a".repeat(32), msg, { sendMessage: () => { throw new Error("x"); } })).toBeNull();
  });
});
