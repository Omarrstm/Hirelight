import { beforeEach, describe, expect, it } from "vitest";
import { CONNECT_TTL_MS, MSG_CANCEL, MSG_CONNECT } from "../../src/lib/extension/connect-protocol";
import { base64url, handleExternal, startConnect, type Deps, type Pending } from "../src/background/connect";

const BASE = "https://hirelight-lilac.vercel.app";
const EXT_ID = "keangmekinmohnkncijadngolelcmkkm";
const TOKEN = `hle_${"A".repeat(43)}`;
const TAB = 42;

let now = 1_000_000;
let pending: Pending | null = null;
let stored: string | null = null;
let opened: string[] = [];

const deps: Deps = {
  base: BASE,
  extensionId: EXT_ID,
  now: () => now,
  randomBytes: (n) => new Uint8Array(n).map((_, i) => (i * 37 + 11) % 256),
  getPending: async () => pending,
  setPending: async (p) => {
    pending = p;
  },
  clearPending: async () => {
    pending = null;
  },
  setToken: async (t) => {
    stored = t;
  },
  openTab: async (url) => {
    opened.push(url);
    return TAB;
  },
};

const page = { origin: BASE, url: `${BASE}/connect-extension?ext=${EXT_ID}&nonce=x`, tab: { id: TAB } };

beforeEach(async () => {
  now = 1_000_000;
  pending = null;
  stored = null;
  opened = [];
});

async function started() {
  await startConnect(deps);
  return pending!.nonce;
}

describe("startConnect", () => {
  it("remembers a fresh 32-byte nonce, opens the connect page with it, and records the tab", async () => {
    const nonce = await started();
    expect(nonce).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(opened).toEqual([`${BASE}/connect-extension?ext=${EXT_ID}&nonce=${nonce}`]);
    expect(pending).toEqual({ nonce, tabId: TAB, expires: now + CONNECT_TTL_MS });
  });

  it("a new Connect replaces the earlier request", async () => {
    const first = await started();
    deps.randomBytes = (n) => new Uint8Array(n).fill(7);
    const second = await started();
    expect(second).not.toBe(first);
    expect(await handleExternal({ type: MSG_CONNECT, nonce: first, token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "bad_nonce" });
  });

  it("base64url has no padding or +/", () => {
    expect(base64url(new Uint8Array([251, 255, 254]))).toBe("-__-");
  });
});

describe("handleExternal: connect", () => {
  it("stores the token for the right page, tab and nonce, then forgets the nonce", async () => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, page, deps)).toEqual({ ok: true });
    expect(stored).toBe(TOKEN);
    expect(pending).toBeNull();
  });

  it("a nonce works once", async () => {
    const nonce = await started();
    await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, page, deps);
    stored = null;
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: `hle_${"B".repeat(43)}` }, page, deps)).toEqual({ ok: false, reason: "bad_nonce" });
    expect(stored).toBeNull();
  });

  it("refuses when nobody clicked Connect (no pending request)", async () => {
    expect(await handleExternal({ type: MSG_CONNECT, nonce: "N".repeat(43), token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "bad_nonce" });
    expect(stored).toBeNull();
  });

  it("refuses a wrong nonce and keeps the real request alive", async () => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CONNECT, nonce: "N".repeat(43), token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "bad_nonce" });
    expect(stored).toBeNull();
    expect(pending?.nonce).toBe(nonce);
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, page, deps)).toEqual({ ok: true });
  });

  it("refuses an expired request and forgets it", async () => {
    const nonce = await started();
    now += CONNECT_TTL_MS + 1;
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "expired" });
    expect(stored).toBeNull();
    expect(pending).toBeNull();
  });

  it.each([
    ["another site", { ...page, origin: "https://evil.example", url: "https://evil.example/connect-extension" }],
    ["http instead of https", { ...page, origin: "http://hirelight-lilac.vercel.app", url: "http://hirelight-lilac.vercel.app/connect-extension" }],
    ["localhost in a prod build", { ...page, origin: "http://localhost:3000", url: "http://localhost:3000/connect-extension" }],
    ["a look-alike host", { ...page, origin: "https://hirelight-lilac.vercel.app.evil.example", url: "https://hirelight-lilac.vercel.app.evil.example/connect-extension" }],
    ["another page on Hirelight", { ...page, url: `${BASE}/dashboard/tracker` }],
    ["no origin", { ...page, origin: undefined }],
    ["no url", { ...page, url: undefined }],
  ])("refuses a message from %s", async (_l, sender) => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, sender, deps)).toEqual({ ok: false, reason: "bad_sender" });
    expect(stored).toBeNull();
    expect(pending?.nonce).toBe(nonce); // the real request is untouched
  });

  it("refuses the right page in a different tab than the one Connect opened", async () => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, { ...page, tab: { id: 7 } }, deps)).toEqual({ ok: false, reason: "bad_sender" });
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, { ...page, tab: undefined }, deps)).toEqual({ ok: false, reason: "bad_sender" });
    expect(stored).toBeNull();
  });

  it("refuses before the tab is known (answer racing the tab opening)", async () => {
    pending = { nonce: "N".repeat(43), tabId: null, expires: now + 1000 };
    expect(await handleExternal({ type: MSG_CONNECT, nonce: "N".repeat(43), token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "bad_sender" });
  });

  it.each([`hle_${"A".repeat(42)}`, "not a token", 42, null])("refuses the token %j and still uses up the nonce", async (token) => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token }, page, deps)).toEqual({ ok: false, reason: "bad_token" });
    expect(stored).toBeNull();
    expect(pending).toBeNull();
  });

  it.each([null, "hi", {}, { type: "other", nonce: "N".repeat(43) }, { type: MSG_CONNECT, nonce: "short", token: TOKEN }])(
    "refuses the message %j",
    async (msg) => {
      await started();
      expect(await handleExternal(msg, page, deps)).toEqual({ ok: false, reason: "bad_message" });
      expect(stored).toBeNull();
    },
  );
});

describe("handleExternal: cancel", () => {
  it("forgets the request and stores nothing", async () => {
    const nonce = await started();
    expect(await handleExternal({ type: MSG_CANCEL, nonce }, page, deps)).toEqual({ ok: true });
    expect(pending).toBeNull();
    expect(stored).toBeNull();
    // and a token sent afterwards with the same nonce is refused
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, page, deps)).toEqual({ ok: false, reason: "bad_nonce" });
  });

  it("a cancel with the wrong nonce or from elsewhere can't cancel the real request", async () => {
    const nonce = await started();
    await handleExternal({ type: MSG_CANCEL, nonce: "N".repeat(43) }, page, deps);
    await handleExternal({ type: MSG_CANCEL, nonce }, { ...page, origin: "https://evil.example" }, deps);
    expect(pending?.nonce).toBe(nonce);
  });
});

describe("dev builds", () => {
  it("accept localhost only when built for localhost", async () => {
    const dev = { ...deps, base: "http://localhost:3000" };
    await startConnect(dev);
    const nonce = pending!.nonce;
    const local = { origin: "http://localhost:3000", url: "http://localhost:3000/connect-extension?x=1", tab: { id: TAB } };
    expect(await handleExternal({ type: MSG_CONNECT, nonce: nonce, token: TOKEN }, page, dev)).toEqual({ ok: false, reason: "bad_sender" });
    expect(await handleExternal({ type: MSG_CONNECT, nonce, token: TOKEN }, local, dev)).toEqual({ ok: true });
  });
});
