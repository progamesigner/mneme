import { expect, test } from "vitest";
import { applyScheme, readScheme, SCHEME_KEY } from "./theme";

const storage = (value?: string) => {
  const data = new Map(value === undefined ? [] : [[SCHEME_KEY, value]]);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
};
const meta = () => ({ content: "light dark" });

test("a stored light or dark is kept; anything else follows the system", () => {
  expect(readScheme(storage("dark"))).toBe("dark");
  expect(readScheme(storage("light"))).toBe("light");
  expect(readScheme(storage())).toBe("system");
  expect(readScheme(storage("blue"))).toBe("system");
});

test("choosing a scheme sets the color-scheme meta and stores only an override", () => {
  const s = storage();
  const m = meta();
  applyScheme("dark", m, s);
  expect(m.content).toBe("dark");
  expect(s.data.get(SCHEME_KEY)).toBe("dark");
  applyScheme("system", m, s);
  expect(m.content).toBe("light dark");
  expect(s.data.has(SCHEME_KEY)).toBe(false);
});

test("the scheme still applies when storage throws", () => {
  const m = meta();
  const broken = {
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("blocked");
    },
    removeItem: () => {
      throw Error("blocked");
    },
  };
  expect(readScheme(broken)).toBe("system");
  applyScheme("light", m, broken);
  expect(m.content).toBe("light");
});
