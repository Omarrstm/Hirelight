// Any other site: the title from the page, the company from og:site_name, and the job text
// from the user's selection or else the page's main content.
import type { Fields } from "./jsonld";
import { elementText, lineText } from "./text";

const MAIN = ["main", "[role='main']", "article", "#content", "#main", ".content", ".job-description", "#job-description"];

const meta = (doc: Document, prop: string): string | undefined =>
  doc.querySelector(`meta[property='${prop}'], meta[name='${prop}']`)?.getAttribute("content")?.trim() || undefined;

/** The page's main content: the first landmark with real text, else the body. */
export function mainContent(doc: Document): string {
  for (const sel of MAIN) {
    const el = doc.querySelector(sel);
    const text = elementText(el);
    if (text.length >= 200) return text;
  }
  return elementText(doc.body);
}

export function parseGeneric(doc: Document): Fields {
  const h1 = lineText(doc.querySelector("main h1, article h1, [role='main'] h1") ?? doc.querySelector("h1"));
  return {
    title: h1 || meta(doc, "og:title") || doc.title.trim() || undefined,
    company: meta(doc, "og:site_name"),
    description: mainContent(doc) || undefined,
  };
}
