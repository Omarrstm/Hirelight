// Injected into the current tab ONLY when the user opens the popup (activeTab +
// chrome.scripting.executeScript). It reads the page once and returns; nothing stays running.
// build.mjs bundles this as `var __hirelightExtract = …; __hirelightExtract.run();` so the
// script's last value (the extracted job) is what executeScript returns.
import { extractJob } from "./index";

export function run() {
  return extractJob(document, location.href, String(window.getSelection?.() ?? ""));
}
