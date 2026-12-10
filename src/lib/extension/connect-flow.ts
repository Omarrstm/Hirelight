// What the /connect-extension page does when the user answers. Kept apart from React so the
// rules (revoke if not delivered, replace only after the click, cancel creates nothing) are
// unit-tested.
import { MSG_CANCEL, MSG_CONNECT, type ConnectMessage, type ConnectReply } from "./connect-protocol";

export type AllowResult =
  | { ok: true; token: string; tokenId: string }
  | { ok: false; code: "limit" }
  | { ok: false; code: "error"; message: string };

export type Deps = {
  /** server action: create a 'connect' token; replaceOldest only after the user clicked "Replace & connect" */
  allow: (replaceOldest: boolean) => Promise<AllowResult>;
  /** server action: revoke one of the user's tokens */
  revoke: (tokenId: string) => Promise<unknown>;
  /** chrome.runtime.sendMessage to the extension; null if it can't be reached */
  send: (msg: ConnectMessage) => Promise<ConnectReply | null>;
};

export type Outcome =
  | { state: "connected" }
  | { state: "limit" }
  | { state: "error"; message: string };

export const NOT_REACHED =
  "We couldn't reach the extension. Make sure Save to Hirelight is installed in this browser, then click Connect in it again.";
export const STALE =
  "This connect request has expired or was already used. Open the Hirelight extension and click Connect again.";

export async function connect(nonce: string, replaceOldest: boolean, deps: Deps): Promise<Outcome> {
  const created = await deps.allow(replaceOldest);
  if (!created.ok) return created.code === "limit" ? { state: "limit" } : { state: "error", message: created.message };

  let reply: ConnectReply | null = null;
  try {
    reply = await deps.send({ type: MSG_CONNECT, nonce, token: created.token });
  } catch {
    reply = null;
  }
  if (reply?.ok === true) return { state: "connected" };

  // Not delivered: the token must not stay usable anywhere.
  try {
    await deps.revoke(created.tokenId);
  } catch {
    // the page says what happened; a leftover token still shows in Settings
  }
  if (!reply) return { state: "error", message: NOT_REACHED };
  return { state: "error", message: reply.reason === "bad_nonce" || reply.reason === "expired" ? STALE : NOT_REACHED };
}

/** Cancel: tell the extension to forget the request. Nothing is created on the server. */
export async function cancel(nonce: string, send: Deps["send"]): Promise<void> {
  try {
    await send({ type: MSG_CANCEL, nonce });
  } catch {
    // the extension's request expires on its own
  }
}

type Runtime = { sendMessage?: (id: string, msg: unknown, cb: (reply: unknown) => void) => void; lastError?: unknown };

/** chrome.runtime.sendMessage as a promise; null if the extension isn't installed or doesn't answer. */
export function sendToExtension(ext: string, msg: ConnectMessage, runtime?: Runtime, timeoutMs = 5000): Promise<ConnectReply | null> {
  const rt = runtime ?? (globalThis as { chrome?: { runtime?: Runtime } }).chrome?.runtime;
  if (!rt?.sendMessage) return Promise.resolve(null); // no extension allows this page
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), timeoutMs);
    try {
      rt.sendMessage!(ext, msg, (reply) => {
        clearTimeout(timer);
        void rt.lastError; // reading it keeps Chrome from logging "Unchecked runtime.lastError"
        const r = reply as ConnectReply | undefined;
        resolve(r && typeof r === "object" && typeof r.ok === "boolean" ? r : null);
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}
