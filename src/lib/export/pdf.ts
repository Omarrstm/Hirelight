import "server-only";
import type { Browser } from "puppeteer-core";
import type { PaperSize } from "./html";

// HTML -> PDF with headless Chromium: HarfBuzz shaping and the Unicode bidi algorithm,
// so Arabic joins and orders exactly as it does in the browser.
// On Vercel the binary comes from @sparticuz/chromium. Elsewhere (local dev, tests) set
// CHROME_PATH, or the Chrome for Testing that the `puppeteer` dev dependency downloads is used.
// The two packages are pinned to the same Chromium major (puppeteer-core 25.11.0 = Chrome 153).

let browser: Promise<Browser> | null = null;

const onServerless = () => !!(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME);

async function launch(): Promise<Browser> {
  const { default: puppeteer } = await import("puppeteer-core");
  if (onServerless()) {
    const { default: chromium } = await import("@sparticuz/chromium");
    return puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: true });
  }
  let executablePath = process.env.CHROME_PATH;
  if (!executablePath) {
    // dev dependency only; never reached on Vercel
    const dev = "puppeteer";
    const { default: full } = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ dev)) as typeof import("puppeteer");
    executablePath = await full.executablePath();
  }
  return puppeteer.launch({ executablePath, headless: true, args: ["--disable-gpu", "--font-render-hinting=none"] });
}

/** One browser per server instance, relaunched if it died. */
async function getBrowser(): Promise<Browser> {
  if (browser) {
    const b = await browser.catch(() => null);
    if (b?.connected) return b;
  }
  browser = launch();
  browser.catch(() => {
    browser = null;
  });
  return browser;
}

export async function htmlToPdf(html: string, size: PaperSize): Promise<Uint8Array> {
  const b = await getBrowser();
  const context = await b.createBrowserContext(); // nothing shared between exports
  try {
    const page = await context.newPage();
    await page.setJavaScriptEnabled(false);
    // Defense in depth next to the page's CSP: the document may load nothing but data: URLs.
    await page.setRequestInterception(true);
    page.on("request", (req) => {
      if (req.url().startsWith("data:")) void req.continue();
      else void req.abort("blockedbyclient");
    });
    await page.setContent(html, { waitUntil: "load", timeout: 15_000 });
    const pdf = await page.pdf({
      format: size === "a4" ? "A4" : "Letter",
      preferCSSPageSize: true,
      printBackground: false,
      tagged: true,
      outline: false,
      displayHeaderFooter: false,
      timeout: 20_000,
    });
    return new Uint8Array(pdf);
  } finally {
    await context.close().catch(() => {});
  }
}

/** For tests: close the shared browser. */
export async function closeBrowser(): Promise<void> {
  const b = await browser?.catch(() => null);
  browser = null;
  await b?.close().catch(() => {});
}
