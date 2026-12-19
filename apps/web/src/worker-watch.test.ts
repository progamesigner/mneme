import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Entry } from "./entry";
import { markLost, watchdog } from "./worker-watch";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

test("the watchdog fires once when nothing arrives within the limit", () => {
  const lost = vi.fn();
  watchdog(1000, lost);
  vi.advanceTimersByTime(999);
  expect(lost).not.toHaveBeenCalled();
  vi.advanceTimersByTime(5000);
  expect(lost).toHaveBeenCalledTimes(1);
});

test("a kick restarts the limit and stop cancels it", () => {
  const lost = vi.fn();
  const dog = watchdog(1000, lost);
  vi.advanceTimersByTime(900);
  dog.kick();
  vi.advanceTimersByTime(900);
  expect(lost).not.toHaveBeenCalled();
  dog.stop();
  vi.advanceTimersByTime(5000);
  expect(lost).not.toHaveBeenCalled();
});

const entry = (state: Entry["state"], over: Partial<Entry> = {}): Entry => ({
  file: new File([], "a.log"),
  state,
  read: 0,
  header: undefined,
  report: undefined,
  partial: false,
  failure: undefined,
  failureKind: undefined,
  region: "",
  version: "",
  kept: undefined,
  savedAt: undefined,
  stale: undefined,
  ...over,
});

test("markLost fails only the file being read, keeps its shown windows and finished files", () => {
  const report = { windows: [] } as unknown as NonNullable<Entry["report"]>;
  const done = entry("done", { report });
  const reading = entry("reading", { report, partial: true });
  const waiting = entry("waiting");
  const out = markLost([done, reading, waiting], "lost");
  expect(out[0]).toBe(done);
  expect(out[1]).toMatchObject({
    state: "error",
    failureKind: "lost",
    partial: true,
  });
  expect(out[1]?.report).toBe(report);
  expect(out[2]).toBe(waiting);
});

test("markLost leaves entries alone when no file is being read", () => {
  const list = [entry("done"), entry("waiting")];
  expect(markLost(list, "memory")).toEqual(list);
});
