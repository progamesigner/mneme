import { describe, expect, test } from "vitest";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const combat = (ms: number, on: boolean) => `260|${at(ms)}|${+on}|${+on}|1|1|c`;
const add = (
  ms: number,
  eff: string,
  src: string,
  tgt: string,
  dur = "15.00",
  count = "00",
) => `26|${at(ms)}|${eff}|Buff|${dur}|${src}|S|${tgt}|T|${count}|1|1|c`;
const remove = (
  ms: number,
  eff: string,
  src: string,
  tgt: string,
  count = "00",
) => `30|${at(ms)}|${eff}|Buff|0.00|${src}|S|${tgt}|T|${count}|1|1|c`;
const run = (...lines: string[]) => windowsOf("statusEvents", lines);

describe("status events", () => {
  test("keeps players' own status lines on any target, with stacks, in the window", () => {
    const [w, ...rest] = run(
      add(500, "A1", "10000001", "10000001"), // before the window
      combat(1000, true),
      add(2000, "A1", "10000001", "10000001", "30.00", "03"), // a proc with three stacks
      add(2500, "4CC", "10000001", "40000001", "30.00"), // a DoT on an enemy
      add(2600, "4CC", "40000001", "10000001"), // an enemy's: dropped
      add(2700, "4CC", "10000002", "40000001", "abc"), // no plain duration: kept, undefined
      remove(3000, "A1", "10000001", "10000001", "01"),
      combat(5000, false),
      remove(5400, "4CC", "10000001", "40000001"), // after the end line: not in the window
      remove(6000, "4CC", "10000002", "40000001"), // same
    );
    expect(rest).toEqual([]);
    expect(
      w?.events.map((e) => [
        e.kind,
        e.effectId.toString(16),
        e.sourceId.toString(16),
        e.targetId.toString(16),
        e.timeMs - (w?.startMs ?? 0),
        e.durationMs,
        e.count,
      ]),
    ).toEqual([
      ["add", "a1", "10000001", "10000001", 1000, 30000, 3],
      ["add", "4cc", "10000001", "40000001", 1500, 30000, 0],
      ["add", "4cc", "10000002", "40000001", 1700, undefined, 0],
      ["remove", "a1", "10000001", "10000001", 2000, undefined, 1],
    ]);
  });
});
