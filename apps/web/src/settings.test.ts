import { expect, test } from "vitest";
import { NAMES_KEY, readNames, storeNames } from "./settings";

const storage = (value?: string) => {
  const data = new Map(value === undefined ? [] : [[NAMES_KEY, value]]);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
};

test("names show by default and stay off once turned off", () => {
  expect(readNames(storage())).toBe(true);
  const s = storage();
  storeNames(false, s);
  expect(s.data.get(NAMES_KEY)).toBe("off");
  expect(readNames(s)).toBe(false);
  storeNames(true, s);
  expect(s.data.has(NAMES_KEY)).toBe(false);
  expect(readNames(s)).toBe(true);
  expect(readNames(storage("anything"))).toBe(true);
});

test("a blocked store shows names and does not throw", () => {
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
  expect(readNames(broken)).toBe(true);
  storeNames(false, broken);
});
