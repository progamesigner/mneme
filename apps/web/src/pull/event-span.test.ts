import { expect, test } from "vitest";
import { eventSpan } from "./event-span";

const END = 300000;

test("a raidwide is seen from 5 s before to 5 s after, inside the pull", () => {
  expect(eventSpan({ kind: "raidwide", offsetMs: 60000 }, END)).toEqual({
    fromMs: 55000,
    toMs: 65000,
  });
  expect(eventSpan({ kind: "raidwide", offsetMs: 2000 }, END)).toEqual({
    fromMs: 0,
    toMs: 7000,
  });
  expect(eventSpan({ kind: "raidwide", offsetMs: 298000 }, END)).toEqual({
    fromMs: 293000,
    toMs: END,
  });
});

test("every event keeps some lead-in, a death 10 s, and downtime spans its whole stretch", () => {
  for (const kind of ["death", "revive", "phase", "downtime"] as const)
    for (const offsetMs of [0, 1000, 60000, END]) {
      const s = eventSpan({ kind, offsetMs, toMs: offsetMs + 20000 }, END);
      expect(s.fromMs).toBeGreaterThanOrEqual(0);
      expect(s.toMs).toBeLessThanOrEqual(END);
      expect(s.fromMs).toBeLessThanOrEqual(s.toMs);
      if (offsetMs >= 10000) expect(s.fromMs).toBeLessThan(offsetMs);
    }
  expect(eventSpan({ kind: "death", offsetMs: 60000 }, END).fromMs).toBe(50000);
  expect(
    eventSpan({ kind: "downtime", offsetMs: 60000, toMs: 90000 }, END).toMs,
  ).toBe(90000);
});

test("a skill use is seen from 5 s before to 10 s after, inside the pull", () => {
  expect(eventSpan({ kind: "use", offsetMs: 60000 }, END)).toEqual({
    fromMs: 55000,
    toMs: 70000,
  });
  expect(eventSpan({ kind: "use", offsetMs: 1000 }, END)).toEqual({
    fromMs: 0,
    toMs: 11000,
  });
  expect(eventSpan({ kind: "use", offsetMs: 295000 }, END)).toEqual({
    fromMs: 290000,
    toMs: END,
  });
});
