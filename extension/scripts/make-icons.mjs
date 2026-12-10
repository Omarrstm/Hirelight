// Renders the Hirelight logo (same SVG as the app header) to the PNG sizes Chrome needs.
// Uses the app's puppeteer dev dependency (run `npm install` at the repo root first).
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="30" height="30" viewBox="0 0 30 30">
  <circle cx="15" cy="15" r="14" fill="#14122B"/>
  <circle cx="15" cy="15" r="6.5" fill="#FFB547"/>
  <circle cx="15" cy="15" r="10" fill="none" stroke="#FFB547" stroke-opacity="0.35" stroke-width="1.5"/>
</svg>`;

const dir = new URL("../icons/", import.meta.url);
mkdirSync(dir, { recursive: true });

const browser = await puppeteer.launch();
try {
  const page = await browser.newPage();
  for (const size of [16, 32, 48, 128]) {
    await page.setViewport({ width: size, height: size, deviceScaleFactor: 1 });
    await page.setContent(
      `<html><body style="margin:0;background:transparent">${svg.replace('width="30" height="30"', `width="${size}" height="${size}"`)}</body></html>`,
    );
    const path = fileURLToPath(new URL(`icon-${size}.png`, dir));
    await page.screenshot({ path, omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } });
    console.log(`icons/icon-${size}.png`);
  }
} finally {
  await browser.close();
}
