import { readdirSync, readFileSync } from "node:fs";
import { expect, test } from "vitest";

// Text sizes, corners and the space between things come from one scale. A value off it is either a mistake or an
// alignment to a drawn shape; those say so by staying at 3 px or less, or by being listed here.
const SPACE = new Set([0, 1, 2, 3, 4, 8, 12, 16, 24, 32]);
const ALLOWED = [
  "padding-inline-start: 54px", // under the name, past the job icon
  "scroll-margin-top: 88px", // clear of the top bar that stays in view
];
const DIR = import.meta.dirname;

const styles = readdirSync(DIR, { recursive: true, encoding: "utf8" })
  .filter((f) => /\.(vue|css)$/.test(f))
  .map((file) => {
    const text = readFileSync(`${DIR}/${file}`, "utf8");
    const css = file.endsWith(".vue")
      ? (/<style[^>]*>([\s\S]*)<\/style>/.exec(text)?.[1] ?? "")
      : text;
    return { file, css: css.replace(/\/\*[\s\S]*?\*\//g, "") };
  });
const declared = (property: RegExp) =>
  styles.flatMap(({ file, css }) =>
    [...css.matchAll(/^\s*([\w-]+):\s*([^;{}]+);/gm)]
      .filter(([, name]) => property.test(name ?? ""))
      .map(([, name, value]) => ({ file, line: `${name}: ${value}` })),
  );

test("space between and inside things is on the scale", () => {
  const off = declared(/^((row-|column-)?gap|padding.*|margin.*|scroll-m.*)$/)
    .filter(({ line }) => !ALLOWED.includes(line) && !/clamp|calc/.test(line))
    .filter(({ line }) =>
      [...line.matchAll(/(\d*\.?\d+)px/g)].some(
        ([, n]) => !SPACE.has(Number(n)),
      ),
    );
  expect(off).toEqual([]);
});

test("text uses the five sizes and corners the shared radii", () => {
  const sized = declared(/^font(-size)?$/).filter(
    ({ line }) => /\dpx/.test(line) && !/calc|max\(/.test(line),
  );
  expect(sized).toEqual([]);
  const corners = declared(/^border(-\w+)*-radius$/).filter(({ line }) =>
    [...line.matchAll(/(\d+)px/g)].some(
      ([, n]) => ![0, 2, 999].includes(Number(n)),
    ),
  );
  expect(corners).toEqual([]);
});
