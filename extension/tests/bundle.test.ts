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
