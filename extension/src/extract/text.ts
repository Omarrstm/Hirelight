// Readable text from page elements, without the page's chrome (menus, buttons, scripts).

export const LIMITS = { title: 200, company: 200, location: 200, post_text: 20_000 } as const;

const SKIP = new Set([
  "SCRIPT", "STYLE", "NOSCRIPT", "TEMPLATE", "SVG", "CANVAS", "IFRAME", "OBJECT",
  "BUTTON", "SELECT", "INPUT", "TEXTAREA", "FORM", "NAV", "HEADER", "FOOTER", "ASIDE", "DIALOG",
]);
// Paragraph-like blocks are separated by a blank line; other blocks (list items, divs, rows) by one line break.
const PARAGRAPH = new Set(["P", "H1", "H2", "H3", "H4", "H5", "H6", "UL", "OL", "DL", "TABLE", "BLOCKQUOTE", "PRE", "HR", "FIGURE"]);
const BLOCK = new Set(["ADDRESS", "ARTICLE", "DD", "DIV", "DT", "FIGCAPTION", "LI", "MAIN", "SECTION", "TBODY", "TD", "TH", "TR"]);

/** Collects text; line breaks are held back and only the largest pending one is written before the next text. */
class TextWriter {
  out: string[] = [];
  private pending = 0;
  brk(n: number) {
    this.pending = Math.max(this.pending, n);
  }
  text(s: string) {
    if (!s.trim()) {
      if (!this.pending) this.out.push(s);
      return;
    }
    if (this.pending && this.out.length) this.out.push("\n".repeat(this.pending));
    this.pending = 0;
    this.out.push(s);
  }
  br() {
    this.pending = Math.min(this.pending + 1, 2);
  }
}

function walk(node: Node, w: TextWriter, inItem = false): void {
  for (const child of Array.from(node.childNodes)) {
    if (child.nodeType === 3) {
      w.text(child.textContent ?? "");
      continue;
    }
    if (child.nodeType !== 1) continue;
    const el = child as Element;
    const tag = el.tagName.toUpperCase();
    if (SKIP.has(tag) || el.getAttribute("aria-hidden") === "true" || el.hasAttribute("hidden")) continue;
    if (tag === "BR") {
      w.br();
      continue;
    }
    // inside a list item, a <p> is just the item's text (no blank lines between bullets)
    const gap = inItem && tag === "P" ? 0 : PARAGRAPH.has(tag) ? 2 : BLOCK.has(tag) ? 1 : 0;
    if (gap) w.brk(gap);
    if (tag === "LI") w.text("• ");
    walk(el, w, tag === "LI" ? true : tag === "UL" || tag === "OL" ? false : inItem);
    if (gap) w.brk(gap);
  }
}

/** Clean up whitespace: single spaces, at most one blank line in a row, bullets kept on their line. */
export function cleanText(s: string): string {
  return s
    .replace(/ /g, " ")
    .split("\n")
    .map((line) => line.replace(/[ \t\f\v\r]+/g, " ").trim())
    .join("\n")
    .replace(/•\s*\n+/g, "• ")
    .replace(/^•\s*$/gm, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Visible-ish text of an element, block elements on their own lines. */
export function elementText(el: Element | null | undefined): string {
  if (!el) return "";
  const w = new TextWriter();
  walk(el, w);
  return cleanText(w.out.join(""));
}

/** One-line text (titles, names). */
export const lineText = (el: Element | null | undefined): string => (el?.textContent ?? "").replace(/\s+/g, " ").trim();

/** Text from an HTML string (JSON-LD descriptions are HTML, sometimes encoded twice). */
export function htmlToText(html: string, parser: DOMParser = new DOMParser()): string {
  let body = parser.parseFromString(html, "text/html").body;
  // "&lt;p&gt;Hello&lt;/p&gt;" decodes to "<p>Hello</p>": parse once more
  if (/<\/?(p|br|li|ul|div|strong|b)\b/i.test(body.textContent ?? "") && !body.querySelector("p, br, li, div")) {
    body = parser.parseFromString(body.textContent ?? "", "text/html").body;
  }
  return elementText(body);
}

/** "Acme &amp; Co" -> "Acme & Co". */
export const decodeEntities = (s: string, parser: DOMParser = new DOMParser()): string =>
  (parser.parseFromString(s, "text/html").body.textContent ?? "").replace(/\s+/g, " ").trim();

/** First element matching any of the selectors, in order. */
export function first(root: ParentNode, selectors: readonly string[]): Element | null {
  for (const sel of selectors) {
    const el = root.querySelector(sel);
    if (el && lineText(el)) return el;
  }
  return null;
}

/** Cut at the limit, on a word boundary when one is close. */
export function clip(s: string, max: number): { text: string; cut: boolean } {
  if (s.length <= max) return { text: s, cut: false };
  const hard = s.slice(0, max);
  const space = hard.search(/\s\S*$/);
  return { text: (space > max - 200 ? hard.slice(0, space) : hard).trimEnd(), cut: true };
}
