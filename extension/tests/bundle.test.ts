import { readFileSync } from "node:fs";
import { build } from "esbuild";
import { describe, expect, it } from "vitest";
import { fixture, pathFromHere } from "./helpers";

const root = pathFromHere("../");

describe("manifest", () => {
  const manifest = JSON.parse(readFileSync(`${root}manifest.json`, "utf8"));

  it("asks only for activeTab, scripting and storage", () => {
    expect(manifest.manifest_version).toBe(3);
    expect([...manifest.permissions].sort()).toEqual(["activeTab", "scripting", "storage"]);
  });

  it("has no host access, content scripts, background worker or remote code", () => {
    for (const key of ["host_permissions", "optional_host_permissions", "content_scripts", "background", "externally_connectable", "web_accessible_resources"]) {
      expect(manifest).not.toHaveProperty(key);
    }
    expect(JSON.stringify(manifest)).not.toMatch(/<all_urls>|\*:\/\//);
  });

  it("has a public key, so the extension ID is stable", () => {
    expect(manifest.key).toMatch(/^MII[A-Za-z0-9+/=]+$/);
    expect(JSON.stringify(manifest)).not.toMatch(/PRIVATE KEY/);
  });
});

describe("built manifest", () => {
  const source = JSON.parse(readFileSync(`${root}manifest.json`, "utf8"));

  it("a prod build lets ONLY the production connect page message the extension", async () => {
    const { buildManifest } = await import("../scripts/manifest.mjs");
    const m = buildManifest(source, "https://hirelight-lilac.vercel.app", false);
    expect(m.externally_connectable).toEqual({ matches: ["https://hirelight-lilac.vercel.app/connect-extension*"] });
    expect(JSON.stringify(m)).not.toContain("localhost");
    expect(m.name).toBe("Save to Hirelight");
  });

  it("a dev build allows ONLY localhost", async () => {
    const { buildManifest } = await import("../scripts/manifest.mjs");
    const m = buildManifest(source, "http://localhost:3000", true);
    expect(m.externally_connectable).toEqual({ matches: ["http://localhost:3000/connect-extension*"] });
    expect(JSON.stringify(m)).not.toContain("vercel.app");
    expect(m.name).toBe("Save to Hirelight (dev)");
  });

  it("adds the service worker but still no host access, content scripts or new permissions", async () => {
    const { buildManifest } = await import("../scripts/manifest.mjs");
    const m = buildManifest(source, "https://hirelight-lilac.vercel.app", false);
    expect(m.background).toEqual({ service_worker: "background.js" });
    expect([...m.permissions].sort()).toEqual(["activeTab", "scripting", "storage"]);
    for (const key of ["host_permissions", "optional_host_permissions", "content_scripts", "web_accessible_resources"]) {
      expect(m).not.toHaveProperty(key);
    }
  });

  it("refuses a base that isn't a bare origin", async () => {
    const { buildManifest } = await import("../scripts/manifest.mjs");
    expect(() => buildManifest(source, "https://hirelight-lilac.vercel.app/", false)).toThrow();
    expect(() => buildManifest(source, "https://hirelight-lilac.vercel.app/x", false)).toThrow();
  });
});

describe("the injected script", () => {
  it("returns the extracted job as its last value (what executeScript hands the popup)", async () => {
    const out = await build({
      entryPoints: [`${root}src/extract/entry.ts`],
      bundle: true,
      write: false,
      format: "iife",
      target: "chrome116",
      globalName: "__hirelightExtract",
      footer: { js: "__hirelightExtract.run();" },
    });
    const code = out.outputFiles[0].text;

    // load a LinkedIn page into the test window, then run the bundle like Chrome would
    const html = fixture("linkedin-job-view.html");
    document.documentElement.innerHTML = html.replace(/^[\s\S]*?<html[^>]*>/i, "").replace(/<\/html>\s*$/i, "");
    document.title = "Senior Frontend Engineer | Northgate Labs | LinkedIn";
    (window as unknown as { happyDOM: { setURL(u: string): void } }).happyDOM.setURL("https://www.linkedin.com/jobs/view/4123456789/?trk=x");

    const result = (0, eval)(code);
    expect(result).toMatchObject({
      title: "Senior Frontend Engineer",
      company: "Northgate Labs",
      location: "Istanbul, Türkiye",
      url: "https://www.linkedin.com/jobs/view/4123456789/",
      source: "linkedin",
    });
    expect(JSON.parse(JSON.stringify(result))).toEqual(result); // serializable across the boundary
  });
});
