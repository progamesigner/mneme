import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { OTHER_ORIGINS } from "./csp";

const ROOT = new URL("../../../", import.meta.url).pathname;
const SOURCES = [
  "apps/web/src",
  "packages/source-act/src",
  "packages/combat/src",
];

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* files(path);
    else if (/\.(ts|vue)$/.test(e.name) && !/\.test\.ts$/.test(e.name))
      yield path;
  }
}

// Comments, and links the reader follows by clicking them, are not requests the page makes.
const strip = (text: string) =>
  text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/(^|\s)\/\/.*$/gm, "$1")
    .replace(/\bhref="[^"]*"/g, "");

// The page promises no tracking and no requests to other sites except XIVAPI's icons (icons.ts). An address of any
// other site in the page's code would be a new kind of request and needs that promise, and csp.ts, changed first.
test("the page's code names no other site than the ones its policy allows", () => {
  const origins = new Map<string, string>();
  for (const path of [
    ...SOURCES.flatMap((d) => [...files(d)]),
    "apps/web/index.html",
  ])
    for (const m of strip(readFileSync(join(ROOT, path), "utf8")).matchAll(
      /\b(?:https?:|wss?:)?\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+/gi,
    ))
      origins.set(m[0].replace(/^\/\//, "https://"), path);
  expect([...origins.keys()]).toEqual([...OTHER_ORIGINS]);
});
