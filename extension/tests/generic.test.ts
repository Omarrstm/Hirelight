import { describe, expect, it } from "vitest";
import { extractJob } from "../src/extract/index";
import { findJobPosting } from "../src/extract/jsonld";
import { cleanText, clip, htmlToText } from "../src/extract/text";
import { pageFrom } from "./helpers";

describe("pages with schema.org JobPosting", () => {
  const job = extractJob(pageFrom("generic-jsonld.html"), "https://boards.greenhouse.io/orbit/jobs/987?gh_src=li&utm_source=linkedin#app");

  it("reads JSON-LD inside @graph, skipping broken JSON-LD blocks", () => {
    expect(job.title).toBe("Site Reliability Engineer");
    expect(job.company).toBe("Orbit & Co");
    expect(job.source).toBe("structured");
  });

  it("lists unique locations and marks remote", () => {
    expect(job.location).toBe("Remote · Berlin, Germany; Lisbon, Portugal");
  });

  it("turns the HTML description into text", () => {
    expect(job.post_text).toBe("Keep our platform up.\n\nYou have\n\n• Linux\n• On-call experience");
  });

  it("keeps the job's own parameters and drops trackers from the URL", () => {
    expect(job.url).toBe("https://boards.greenhouse.io/orbit/jobs/987?gh_src=li");
  });

  it("returns null when there is no JobPosting", () => {
    expect(findJobPosting(pageFrom("generic-article.html"))).toBeNull();
  });
});

describe("generic fallback", () => {
  const doc = pageFrom("generic-article.html");

  it("takes the title from the main h1 and the company from og:site_name", () => {
    const job = extractJob(doc, "https://mavi.studio/careers/product-designer/");
    expect(job.title).toBe("Product Designer");
    expect(job.company).toBe("Mavi Studio");
    expect(job.location).toBe("");
    expect(job.url).toBe("https://mavi.studio/careers/product-designer");
  });

  it("uses the main content, without nav, footer, aside, scripts or buttons", () => {
    const job = extractJob(doc, "https://mavi.studio/careers/product-designer/");
    expect(job.source).toBe("page");
    expect(job.post_text).toContain("Mavi Studio is a ten-person design studio in Kadıköy.");
    expect(job.post_text).toContain("• Run research sessions with real users");
    expect(job.post_text).not.toMatch(/Home|Latest posts|Privacy|should never appear|Apply now|font-family/);
  });

  it("prefers the user's selection over everything else", () => {
    const job = extractJob(doc, "https://mavi.studio/careers/product-designer/", "  Run research sessions\u00a0with real users \n\n\n\n Design flows  ");
    expect(job.source).toBe("selection");
    expect(job.post_text).toBe("Run research sessions with real users\n\nDesign flows");
  });

  it("a selection also wins on LinkedIn", () => {
    const job = extractJob(pageFrom("linkedin-job-view.html"), "https://www.linkedin.com/jobs/view/4123456789/", "Only this part");
    expect(job.source).toBe("selection");
    expect(job.post_text).toBe("Only this part");
    expect(job.title).toBe("Senior Frontend Engineer");
  });

  it("falls back to og:title, then the document title, when there is no h1", () => {
    const withOg = new DOMParser().parseFromString(
      "<html><head><title>Doc title</title><meta property='og:title' content='OG title'></head><body><p>x</p></body></html>",
      "text/html",
    );
    expect(extractJob(withOg, "https://x.example/a").title).toBe("OG title");
    const bare = new DOMParser().parseFromString("<html><head><title> Doc title </title></head><body></body></html>", "text/html");
    expect(extractJob(bare, "https://x.example/a").title).toBe("Doc title");
  });

  it("gives an empty URL for pages that can't be saved", () => {
    expect(extractJob(pageFrom("generic-article.html"), "file:///C:/jobs/page.html").url).toBe("");
  });
});

describe("limits", () => {
  it("cuts the description at 20,000 characters on a word boundary and flags it", () => {
    const long = "word ".repeat(5_000); // 25,000 chars
    const job = extractJob(pageFrom("generic-article.html"), "https://x.example/a", long);
    expect(job.post_text.length).toBeLessThanOrEqual(20_000);
    expect(job.post_text.endsWith("word")).toBe(true);
    expect(job.truncated).toBe(true);
  });

  it("cuts long titles to 200", () => {
    const doc = new DOMParser().parseFromString(`<html><body><h1>${"T".repeat(300)}</h1></body></html>`, "text/html");
    expect(extractJob(doc, "https://x.example/a").title).toHaveLength(200);
  });

  it("clip leaves short text alone", () => {
    expect(clip("short", 10)).toEqual({ text: "short", cut: false });
  });
});

describe("text helpers", () => {
  it("cleanText collapses whitespace and blank lines", () => {
    expect(cleanText("  a \t b\n\n\n\n c  \n•\n d")).toBe("a b\n\nc\n• d");
  });

  it("htmlToText handles plain and double-encoded HTML", () => {
    expect(htmlToText("<p>One</p><p>Two</p>")).toBe("One\n\nTwo");
    expect(htmlToText("&lt;p&gt;One&lt;/p&gt;&lt;ul&gt;&lt;li&gt;A&lt;/li&gt;&lt;/ul&gt;")).toBe("One\n\n• A");
    expect(htmlToText("Just text &amp; more")).toBe("Just text & more");
  });
});
