import { describe, expect, it } from "vitest";
import { normalizeJobUrl } from "@/lib/jobs/normalize-url";
import { JobPatch } from "@/lib/jobs/schema";

describe("normalizeJobUrl", () => {
  it.each([
    ["https://www.linkedin.com/jobs/view/4123456789/", "https://www.linkedin.com/jobs/view/4123456789/"],
    ["https://www.linkedin.com/jobs/view/4123456789/?trk=public_jobs&refId=abc#x", "https://www.linkedin.com/jobs/view/4123456789/"],
    ["https://tr.linkedin.com/jobs/view/frontend-engineer-at-acme-4123456789", "https://www.linkedin.com/jobs/view/4123456789/"],
    ["https://www.linkedin.com/jobs/search/?currentJobId=4123456789&keywords=react", "https://www.linkedin.com/jobs/view/4123456789/"],
    ["https://www.linkedin.com/jobs/collections/recommended/?currentJobId=4123456789", "https://www.linkedin.com/jobs/view/4123456789/"],
    // 2026 search page
    ["https://www.linkedin.com/jobs/search-results/?currentJobId=4498707435&keywords=jobs&origin=JOBS_HOME", "https://www.linkedin.com/jobs/view/4498707435/"],
    ["https://linkedin.com/comm/jobs/view/4123456789", "https://www.linkedin.com/jobs/view/4123456789/"],
  ])("LinkedIn %s -> one canonical view URL", (raw, want) => {
    expect(normalizeJobUrl(raw)).toBe(want);
  });

  it("drops the fragment, login info, trackers and the trailing slash; sorts the rest", () => {
    expect(normalizeJobUrl("https://user:pw@Boards.Greenhouse.io/acme/jobs/123/?utm_source=x&gh_src=a&b=2&a=1&gclid=z#apply")).toBe(
      "https://boards.greenhouse.io/acme/jobs/123?a=1&b=2&gh_src=a",
    );
  });

  it("keeps parameters that pick the job (e.g. Greenhouse gh_jid)", () => {
    expect(normalizeJobUrl("https://acme.com/careers?gh_jid=4567")).toBe("https://acme.com/careers?gh_jid=4567");
  });

  it("gives the same URL for the same page however it was reached", () => {
    const a = normalizeJobUrl("https://jobs.lever.co/acme/abc-123?utm_campaign=x");
    const b = normalizeJobUrl("https://jobs.lever.co/acme/abc-123/#top");
    expect(a).toBe(b);
  });

  it("a LinkedIn page without a job id is treated like any other page", () => {
    expect(normalizeJobUrl("https://www.linkedin.com/feed/?trk=x")).toBe("https://www.linkedin.com/feed");
  });

  it.each(["", "not a url", "javascript:alert(1)", "chrome://extensions", "file:///C:/x.html", "ftp://x.com/a", `https://x.com/${"a".repeat(2100)}`])(
    "rejects %j",
    (raw) => {
      expect(normalizeJobUrl(raw)).toBeNull();
    },
  );
});

describe("JobPatch url and location", () => {
  it("normalizes the link and trims the location", () => {
    const p = JobPatch.parse({ url: " https://acme.com/jobs/1/?utm_source=li ", location: "  Istanbul " });
    expect(p).toEqual({ url: "https://acme.com/jobs/1", location: "Istanbul" });
  });

  it("clears both with an empty string", () => {
    expect(JobPatch.parse({ url: "", location: "" })).toEqual({ url: null, location: null });
  });

  it.each([{ url: "acme.com/jobs" }, { url: "javascript:alert(1)" }, { location: "x".repeat(201) }])("rejects %j", (patch) => {
    expect(JobPatch.safeParse(patch).success).toBe(false);
  });
});
