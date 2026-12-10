// The one-click connect handshake between /connect-extension and the extension's service
// worker. Shared by the app and the extension (extension/ imports this file), so it stays
// dependency-free.
//
//  1. popup -> service worker: "start-connect"
//  2. service worker: makes a nonce, opens CONNECT_PATH?ext=<its id>&nonce=<nonce>, remembers
//     { nonce, tabId, expires } for CONNECT_TTL_MS
//  3. page, after the user clicks Allow: creates a token, then
//     chrome.runtime.sendMessage(ext, { type: CONNECT, nonce, token })
//  4. service worker: accepts only from the Hirelight origin, that page, that tab, that nonce
//     (once, before it expires); stores the token; replies { ok: true }
//  5. page: if the reply isn't { ok: true }, revokes the token it just created
//  Cancel: page sends { type: CANCEL, nonce }; nothing is created.

export const CONNECT_PATH = "/connect-extension";
export const CONNECT_TTL_MS = 10 * 60_000;

export const MSG_CONNECT = "hirelight-connect";
export const MSG_CANCEL = "hirelight-connect-cancel";

/** 32 random bytes, base64url. */
export const NONCE_RE = /^[A-Za-z0-9_-]{43}$/;
/** A Chrome extension ID. */
export const EXT_ID_RE = /^[a-p]{32}$/;

export type ConnectMessage =
  | { type: typeof MSG_CONNECT; nonce: string; token: string }
  | { type: typeof MSG_CANCEL; nonce: string };

export type RejectReason = "bad_sender" | "bad_message" | "bad_nonce" | "expired" | "bad_token";
export type ConnectReply = { ok: true } | { ok: false; reason: RejectReason };
