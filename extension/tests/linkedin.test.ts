import { describe, expect, it } from "vitest";
import { extractJob } from "../src/extract/index";
import { firstSegment, fromDocumentTitle, parseLinkedIn } from "../src/extract/linkedin";
import { pageFrom } from "./helpers";

describe("LinkedIn job view (signed in)", () => {
  const job = extractJob(pageFrom("linkedin-job-view.html"), "https://www.linkedin.com/jobs/view/4123456789/?trk=flagship3_search&refId=abc");

  it("reads title, company and location from the top card", () => {
    expect(job.title).toBe("Senior Frontend Engineer");
    expect(job.company).toBe("Northgate Labs");
    expect(job.location).toBe("Istanbul, Türkiye");
    expect(job.source).toBe("linkedin");
  });

  it("uses the canonical job URL, without trackers", () => {
    expect(job.url).toBe("https://www.linkedin.com/jobs/view/4123456789/");
  });

  it("reads the description as plain text with bullets, without 'About the job' or buttons", () => {
    expect(job.post_text).toBe(
      [
        "Northgate Labs builds logistics software used by 400 warehouses across Europe.",
        "",
        "What you'll do",
        "",
        "• Build our React & TypeScript dashboard",
        "• Own performance and accessibility",
        "",
        "Requirements",
        "",
        "• 5+ years of frontend experience",
        "• Turkish or English at a professional level",
      ].join("\n"),
    );
    expect(job.post_text).not.toMatch(/About the job|See less|Easy Apply|People also viewed/);
    expect(job.truncated).toBe(false);
  });
});

describe("LinkedIn search page with a job selected", () => {
  const job = extractJob(
    pageFrom("linkedin-search.html"),
    "https://www.linkedin.com/jobs/search/?currentJobId=4000000002&keywords=frontend&geoId=102105699",
  );

  it("reads the job in the detail pane, not the list", () => {
    expect(job.title).toBe("Frontend Developer (React)");
    expect(job.company).toBe("Pazar Commerce");
    expect(job.location).toBe("Istanbul, Türkiye (Remote)");
    expect(job.post_text).toBe("Pazar Commerce is hiring a React developer for its checkout team.\n\n• Next.js and TypeScript\n• Testing with Vitest");
    expect(job.post_text).not.toContain("Mobile Developer");
  });

  it("turns the search URL into the job's own URL", () => {
    expect(job.url).toBe("https://www.linkedin.com/jobs/view/4000000002/");
  });
});

describe("LinkedIn public page (signed out)", () => {
  const job = extractJob(pageFrom("linkedin-guest.html"), "https://tr.linkedin.com/jobs/view/data-analyst-at-kervan-data-4111111111");

  it("reads the public layout's classes", () => {
    expect(job.title).toBe("Data Analyst");
    expect(job.company).toBe("Kervan Data");
    expect(job.location).toBe("Izmir, Izmir, Türkiye");
    expect(job.post_text).toBe("Analyse shipping data and build weekly reports.\n\n• SQL\n• Python\n• Looker");
    expect(job.url).toBe("https://www.linkedin.com/jobs/view/4111111111/");
  });
});

describe("LinkedIn after an unknown redesign", () => {
  const job = extractJob(pageFrom("linkedin-unknown-layout.html"), "https://www.linkedin.com/jobs/view/4222222222/");

  it("falls back to the document title for title and company", () => {
    expect(job.title).toBe("Platform Engineer");
    expect(job.company).toBe("Atlas Cloud");
    expect(job.location).toBe("");
  });

  it("falls back to the page's main text for the description (and says so)", () => {
    expect(job.source).toBe("page");
    expect(job.post_text).toContain("We run Kubernetes for 2,000 customers");
    expect(job.post_text).toContain("Remote within Europe.");
    expect(job.post_text).not.toMatch(/Home|© LinkedIn/);
  });
});

// Dec 2026 layout: hashed class names, no h1; structure taken from a real job page.
describe("LinkedIn 2026 search page, job in the side panel", () => {
  const job = extractJob(
    pageFrom("linkedin-2026-search.html"),
    "https://www.linkedin.com/jobs/search-results/?currentJobId=4400000002&keywords=jobs&origin=JOBS_HOME",
  );

  it("reads the selected job's top card, not the job list", () => {
    expect(job.title).toBe("Frontend Developer (Remote)");
    expect(job.company).toBe("Corvid Talent");
    expect(job.location).toBe("United States (Remote)");
    expect(job.source).toBe("linkedin");
  });

  it("reads the description box only: no '… more', benefits, or About the company", () => {
    expect(job.post_text).toBe(
      [
        "This is a fully remote job",
        "",
        "About the role:",
        "",
        "You'll build storefronts on our commerce platform, from design handoff to launch.",
        "",
        "Requirements:",
        "",
        "• 3+ years of HTML, CSS and JavaScript",
        "• Experience with Shopify or a similar platform",
      ].join("\n"),
    );
    expect(job.post_text).not.toMatch(/more$|Benefits|curated roles|Beauty Advisor|Premium/);
  });

  it("turns /jobs/search-results/?currentJobId= into the job's own URL", () => {
    expect(job.url).toBe("https://www.linkedin.com/jobs/view/4400000002/");
  });
});

describe("LinkedIn 2026 full job page", () => {
  const job = extractJob(pageFrom("linkedin-2026-view.html"), "https://www.linkedin.com/jobs/view/4400000003/");

  it("reads title (plain text, no link), company, and location with the workplace type", () => {
    expect(job.title).toBe("Backend Engineer");
    expect(job.company).toBe("Lodos Systems");
    expect(job.location).toBe("Izmir, Türkiye (Hybrid)");
    expect(job.url).toBe("https://www.linkedin.com/jobs/view/4400000003/");
  });

  it("reads the description", () => {
    expect(job.source).toBe("linkedin");
    expect(job.post_text).toBe(
      "Lodos Systems runs payment APIs for 300 merchants in Türkiye.\n\nYou will\n\n• Design Go services backed by Postgres\n• Share on-call with four engineers",
    );
  });

  it("never takes the company name as the title (seen mid-render on a live page)", () => {
    const doc = pageFrom("linkedin-2026-view.html");
    const link = doc.querySelector("a[aria-label^='Company, ']")!;
    const stray = doc.createElement("p");
    stray.textContent = "Lodos Systems";
    link.parentElement!.after(stray); // the name outside its link, before the title
    expect(extractJob(doc, "https://www.linkedin.com/jobs/view/4400000003/").title).toBe("Backend Engineer");
  });

  it("doesn't take the company from the document title when the page has it", () => {
    const doc = pageFrom("linkedin-2026-view.html");
    doc.title = "Something else | Wrong Co | LinkedIn";
    expect(extractJob(doc, "https://www.linkedin.com/jobs/view/4400000003/").company).toBe("Lodos Systems");
  });
});

describe("helpers", () => {
  it("firstSegment keeps the place, not the age or applicants", () => {
    expect(firstSegment("Istanbul, Türkiye · 2 weeks ago · Over 100 applicants")).toBe("Istanbul, Türkiye");
    expect(firstSegment("Remote")).toBe("Remote");
  });

  it.each([
    ["Senior Dev | Acme | LinkedIn", { title: "Senior Dev", company: "Acme" }],
    ["(5) Senior Dev | Acme | LinkedIn", { title: "Senior Dev", company: "Acme" }],
    ["Acme hiring Senior Dev in Ankara, Türkiye | LinkedIn", { title: "Senior Dev", company: "Acme", location: "Ankara, Türkiye" }],
    ["Jobs | LinkedIn", {}],
    ["LinkedIn", {}],
  ])("fromDocumentTitle(%j)", (title, want) => {
    expect(fromDocumentTitle(title)).toEqual(want);
  });

  it("parseLinkedIn on an empty page returns nothing rather than throwing", () => {
    const doc = new DOMParser().parseFromString("<html><body></body></html>", "text/html");
    expect(parseLinkedIn(doc)).toEqual({ title: undefined, company: undefined, location: undefined, description: undefined });
  });
});
