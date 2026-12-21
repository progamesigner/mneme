import { expect, test } from "vitest";
import {
  isRef,
  newRef,
  parseRoute,
  type Route,
  routePath,
  SAMPLE_REF,
} from "./route";

function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}
const fill = (rand: () => number) => (bytes: Uint8Array) => {
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(rand() * 256);
};

// Routes of every shape: home, one or several reports, a fight and pull, and a member.
function routes(seed: number, n: number): Route[] {
  const rand = random(seed);
  const count = () => 1 + Math.floor(rand() * (rand() < 0.1 ? 999_999 : 40));
  return Array.from({ length: n }, () => {
    if (rand() < 0.1) return { kind: "home" };
    const refs = Array.from({ length: 1 + Math.floor(rand() * 4) }, () =>
      rand() < 0.1 ? SAMPLE_REF : newRef(fill(rand)),
    );
    const unique = [...new Set(refs)];
    const shape = rand();
    if (shape < 0.3) return { kind: "log", refs: unique };
    const at = {
      kind: "log" as const,
      refs: unique,
      fight: count(),
      pull: count(),
    };
    return shape < 0.6 ? at : { ...at, member: count() };
  });
}

test("every route survives its path, and paths hold only refs, numbers and fixed words", () => {
  for (const route of routes(7, 2000)) {
    const path = routePath(route);
    expect(parseRoute(path)).toEqual(route);
    expect(path).toMatch(/^\/(r\/[a-z2-7+]+(\/\d+\/\d+(\/p\d+)?)?)?$/);
  }
});

test("a name, a file name or anything else from a log never parses as a route", () => {
  for (const path of [
    "/r/Network_30307_20261207.log",
    "/r/Alpha%20Bravo",
    "/r/abcdefghij/1/2/Alpha",
    "/r/abcdefghij/1/2/p3/x",
    "/r/abcdefghij/0/1",
    "/r/abcdefghij/1",
    "/r/abcdefghij+abcdefghij",
    "/r/ABCDEFGHIJ",
    "/r/abcdefghi1",
    "/s/abc",
    "/r/",
  ])
    expect(parseRoute(path), path).toBeUndefined();
  expect(parseRoute("/")).toEqual({ kind: "home" });
  expect(parseRoute("/r/sample/")).toEqual({ kind: "log", refs: ["sample"] });
});

test("new refs are ten base32 letters and digits", () => {
  const rand = random(3);
  const seen = new Set<string>();
  for (let i = 0; i < 1000; i++) {
    const ref = newRef(fill(rand));
    expect(isRef(ref)).toBe(true);
    seen.add(ref);
  }
  expect(seen.size).toBe(1000);
});
