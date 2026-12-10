// The manifest that goes into dist/, from manifest.json plus what depends on the build:
//  - externally_connectable: ONLY the connect page on the server this build talks to
//    (prod build: the production URL; dev build: localhost; never both)
//  - the service worker that receives the connect page's answer
export const CONNECT_PATH = "/connect-extension";

/** @param {Record<string, unknown>} source manifest.json @param {string} base origin, e.g. "https://hirelight-lilac.vercel.app" */
export function buildManifest(source, base, dev) {
  const origin = new URL(base).origin;
  if (origin !== base) throw new Error(`base must be a bare origin: ${base}`);
  return {
    ...source,
    name: dev ? `${source.name} (dev)` : source.name,
    background: { service_worker: "background.js" },
    externally_connectable: { matches: [`${origin}${CONNECT_PATH}*`] },
  };
}
