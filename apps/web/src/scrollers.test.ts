import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const vueFiles = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
    d.isDirectory()
      ? vueFiles(join(dir, d.name))
      : d.name.endsWith(".vue")
        ? [join(dir, d.name)]
        : [],
  );

// A hidden label is positioned absolutely; outside a positioned scroller it sits past the page edge and widens it.
test("a sideways scroller around hidden labels is their positioned ancestor", () => {
  const root = new URL(".", import.meta.url).pathname;
  const loose: string[] = [];
  for (const file of vueFiles(root)) {
    const source = readFileSync(file, "utf8");
    if (!source.includes('class="visually-hidden"')) continue;
    const style = source.slice(
      source.indexOf(">", source.indexOf("<style")) + 1,
    );
    for (const [, selector, body] of style.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      if (
        /overflow(-x)?:\s*auto/.test(body ?? "") &&
        !/position:/.test(body ?? "")
      )
        loose.push(`${file.slice(root.length)} ${selector?.trim()}`);
  }
  expect(loose).toEqual([]);
});
