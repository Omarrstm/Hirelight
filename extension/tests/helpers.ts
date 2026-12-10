import { readFileSync } from "node:fs";
import { fileURLToPath, URL as NodeURL } from "node:url";

// node:url's URL: under happy-dom the global URL is the browser one, which rejects file: paths here.
export const pathFromHere = (rel: string): string => fileURLToPath(new NodeURL(rel, import.meta.url));

export const fixture = (name: string): string => readFileSync(pathFromHere(`./fixtures/${name}`), "utf8");

/** A Document parsed from a fixture, like the page the user has open. */
export const pageFrom = (name: string): Document => new DOMParser().parseFromString(fixture(name), "text/html");
