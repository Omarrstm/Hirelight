// Builds the extension into dist/ (load that folder with "Load unpacked").
//   npm run build       -> talks to https://hirelight-lilac.vercel.app
//   npm run build:dev   -> talks to http://localhost:3000, named "Save to Hirelight (dev)"
//   HIRELIGHT_URL=https://… npm run build   -> any other server (e.g. a preview deployment)
import { build } from "esbuild";
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { buildManifest } from "./scripts/manifest.mjs";

const dev = process.argv.includes("--dev");
const raw = process.env.HIRELIGHT_URL ?? (dev ? "http://localhost:3000" : "https://hirelight-lilac.vercel.app");
const server = new URL(raw);
if (!["https:", "http:"].includes(server.protocol)) throw new Error(`HIRELIGHT_URL must be http(s): ${raw}`);
if (server.protocol === "http:" && !["localhost", "127.0.0.1"].includes(server.hostname)) {
  throw new Error("Only localhost may use plain http; the token must not travel unencrypted.");
}
const base = server.origin;

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const out = "dist";
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

const common = { bundle: true, format: "iife", target: "chrome116", minify: !dev, legalComments: "none", logLevel: "warning" };

const define = { __HIRELIGHT_URL__: JSON.stringify(base) };
await build({ ...common, entryPoints: { popup: "src/popup/popup.ts" }, outdir: out, define });
await build({ ...common, entryPoints: { background: "src/background/index.ts" }, outdir: out, define });
// The last statement's value is what chrome.scripting.executeScript returns.
await build({
  ...common,
  entryPoints: { extract: "src/extract/entry.ts" },
  outdir: out,
  globalName: "__hirelightExtract",
  footer: { js: "__hirelightExtract.run();" },
});

cpSync("src/popup/popup.html", `${out}/popup.html`);
cpSync("src/popup/popup.css", `${out}/popup.css`);
if (!existsSync("icons/icon-128.png")) throw new Error("icons/ is missing: run npm run make-icons");
cpSync("icons", `${out}/icons`, { recursive: true });

const source = JSON.parse(readFileSync("manifest.json", "utf8"));
if (!source.key) console.warn("manifest.json has no key: the extension ID will depend on the folder. Run npm run make-key.");
writeFileSync(`${out}/manifest.json`, JSON.stringify(buildManifest(source, base, dev), null, 2));

console.log(`Built dist/ for ${base}${dev ? " (dev)" : ""}`);
