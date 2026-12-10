// The service worker's half of the one-click connect (see src/lib/extension/connect-protocol.ts
// in the app). Pure logic with the Chrome APIs passed in, so every rule is unit-tested.
import {
  CONNECT_PATH,
  CONNECT_TTL_MS,
  MSG_CANCEL,
  MSG_CONNECT,
  NONCE_RE,
  type ConnectReply,
} from "../../../src/lib/extension/connect-protocol";
import { TOKEN_RE } from "../popup/api";

export const PENDING_KEY = "pendingConnect";
export const TOKEN_KEY = "token";

export type Pending = { nonce: string; tabId: number | null; expires: number };

export type Deps = {
  /** the Hirelight origin this build talks to, e.g. "https://hirelight-lilac.vercel.app" */
  base: string;
  extensionId: string;
  now: () => number;
  randomBytes: (n: number) => Uint8Array;
  /** chrome.storage.session: the pending request (memory only, gone when the browser closes) */
  getPending: () => Promise<Pending | null>;
  setPending: (p: Pending) => Promise<void>;
  clearPending: () => Promise<void>;
  /** chrome.storage.local: the token */
  setToken: (token: string) => Promise<void>;
  openTab: (url: string) => Promise<number | null>;
};

export const base64url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** "Connect to Hirelight" in the popup: remember a fresh nonce, then open the connect page. */
export async function startConnect(d: Deps): Promise<void> {
  const nonce = base64url(d.randomBytes(32));
  // stored before the tab exists, so an answer can never arrive for an unknown request
  await d.setPending({ nonce, tabId: null, expires: d.now() + CONNECT_TTL_MS });
  const url = `${d.base}${CONNECT_PATH}?ext=${d.extensionId}&nonce=${nonce}`;
  const tabId = await d.openTab(url);
  await d.setPending({ nonce, tabId, expires: d.now() + CONNECT_TTL_MS });
}

type Sender = { origin?: string; url?: string; tab?: { id?: number } };

const reject = (reason: Extract<ConnectReply, { ok: false }>["reason"]): ConnectReply => ({ ok: false, reason });

/**
 * A message from a web page (chrome.runtime.onMessageExternal). externally_connectable already
 * limits which pages can send; this checks again, then requires the nonce from a request the
 * user started in the popup, from the tab it opened, before it expires. A nonce works once.
 */
export async function handleExternal(msg: unknown, sender: Sender, d: Deps): Promise<ConnectReply> {
  let senderPath: string | null = null;
  try {
    senderPath = sender.url ? new URL(sender.url).pathname : null;
  } catch {
    senderPath = null;
  }
  if (sender.origin !== d.base || senderPath !== CONNECT_PATH) return reject("bad_sender");

  const m = msg as { type?: unknown; nonce?: unknown; token?: unknown } | null;
  if (!m || typeof m !== "object" || (m.type !== MSG_CONNECT && m.type !== MSG_CANCEL)) return reject("bad_message");
  if (typeof m.nonce !== "string" || !NONCE_RE.test(m.nonce)) return reject("bad_message");

  const pending = await d.getPending();
  // A wrong nonce or tab leaves the real pending request alone (a stray page can't cancel it).
  if (!pending || m.nonce !== pending.nonce) return reject("bad_nonce");
  if (pending.tabId === null || sender.tab?.id !== pending.tabId) return reject("bad_sender");

  await d.clearPending(); // used once, whatever happens next
  if (d.now() > pending.expires) return reject("expired");

  if (m.type === MSG_CANCEL) return { ok: true };
  if (typeof m.token !== "string" || !TOKEN_RE.test(m.token)) return reject("bad_token");
  await d.setToken(m.token);
  return { ok: true };
}
