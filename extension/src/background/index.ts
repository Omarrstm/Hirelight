// Service worker: only for the one-click connect. It wakes for two messages and sleeps again.
//  - "start-connect" from our own popup
//  - the connect page's answer (onMessageExternal; only pages listed in externally_connectable)
import { handleExternal, PENDING_KEY, startConnect, TOKEN_KEY, type Deps, type Pending } from "./connect";

declare const __HIRELIGHT_URL__: string; // set by build.mjs

const deps: Deps = {
  base: __HIRELIGHT_URL__,
  extensionId: chrome.runtime.id,
  now: () => Date.now(),
  randomBytes: (n) => crypto.getRandomValues(new Uint8Array(n)),
  getPending: async () => ((await chrome.storage.session.get(PENDING_KEY))[PENDING_KEY] as Pending | undefined) ?? null,
  setPending: (p) => chrome.storage.session.set({ [PENDING_KEY]: p }),
  clearPending: () => chrome.storage.session.remove(PENDING_KEY),
  setToken: (token) => chrome.storage.local.set({ [TOKEN_KEY]: token }),
  openTab: async (url) => (await chrome.tabs.create({ url })).id ?? null,
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (sender.id !== chrome.runtime.id || (msg as { type?: string })?.type !== "start-connect") return false;
  startConnect(deps).then(
    () => reply({ ok: true }),
    () => reply({ ok: false }),
  );
  return true; // reply comes later
});

chrome.runtime.onMessageExternal.addListener((msg, sender, reply) => {
  handleExternal(msg, sender, deps).then(reply, () => reply({ ok: false, reason: "bad_message" }));
  return true;
});
