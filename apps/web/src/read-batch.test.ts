import { expect, test, vi } from "vitest";
import { type BatchFile, readBatch, type WorkerMessage } from "./read-batch";

const T = (s: number) =>
  `2026-12-13T12:00:${String(s).padStart(2, "0")}.0000000+08:00`;
const combatant = (id: string) =>
  `03|${T(0)}|${id}|Name|15|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
const hit = (s: number, id: string) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  const pairs = ["3", "100000", ...Array(14).fill("0")];
  return `21|${T(s)}|${id}|A|1F|Heavy Swing|40000001|B|${[...pairs, ...tail].join("|")}|c\n`;
};
const death = (s: number, id: string) =>
  `25|${T(s)}|${id}|Name|40000001|Boss|c\n`;
const fight = (from: number, id: string, extra = "") =>
  combat(from, true) + hit(from + 1, id) + extra + combat(from + 3, false);

// Log text per file; reading A fails at the slice that starts at failAt.
function run(texts: string[], failAt: number) {
  const bytes = texts.map((t) => new TextEncoder().encode(t));
  const files: BatchFile[] = bytes.map((b) => ({ size: b.length }));
  const messages: WorkerMessage[] = [];
  readBatch(
    { files, players: [] },
    (file, start, end) => {
      const i = files.indexOf(file);
      if (i === 0 && start >= failAt && end - start < 64) throw Error("gone");
      return (bytes[i] as Uint8Array).slice(start, end);
    },
    (m) => messages.push(m),
    32,
  );
  return messages;
}

test("after a read error, later files number players on from the partial report kept on the page", () => {
  // A: 10000001 fights and 10000003 only dies; a second fight never arrives. B: only 10000002.
  const firstFight =
    combatant("10000001") + fight(1, "10000001", death(2, "10000003"));
  const a = firstFight + fight(10, "10000004") + fight(20, "10000004");
  const b = combatant("10000002") + fight(30, "10000002");
  const messages = run([a, b], firstFight.length + 64);
  const partial = messages.find((m) => m.type === "partial");
  const error = messages.find((m) => m.type === "error");
  const done = messages.find((m) => m.type === "done");
  expect(partial?.players).toEqual([
    [0x10000001, 1],
    [0x10000003, 2],
  ]);
  expect(error?.type === "error" && error.players).toEqual(partial?.players);
  expect(done?.report?.windows[0]?.rows.map((r) => r.player)).toEqual([3]);
});

test("a read error before any partial report keeps the numbers the file started with", () => {
  const a = combatant("10000001") + fight(1, "10000001");
  const b = combatant("10000002") + fight(30, "10000002");
  const messages = run([a, b], 0);
  expect(messages.find((m) => m.type === "error")).toMatchObject({
    players: [],
  });
  const done = messages.find((m) => m.type === "done");
  expect(done?.report?.windows[0]?.rows.map((r) => r.player)).toEqual([1]);
});

test("a RangeError (allocation failed) is reported as running out of memory", () => {
  const a = combatant("10000001") + fight(1, "10000001");
  const messages: WorkerMessage[] = [];
  const bytes = new TextEncoder().encode(a);
  readBatch(
    { files: [{ size: bytes.length }], players: [] },
    () => {
      throw new RangeError("Array buffer allocation failed");
    },
    (m) => messages.push(m),
    32,
  );
  expect(messages[0]).toMatchObject({ type: "error", memory: true });
  const other = run([a], 0);
  expect(other.find((m) => m.type === "error")).toMatchObject({
    memory: false,
  });
});

test("a partial report that took long to send waits ten times as long before the next one", () => {
  // Reading a slice takes 200 ms here and sending a partial report 300 ms.
  let clock = 0;
  const now = vi.spyOn(performance, "now").mockImplementation(() => clock);
  const text =
    combatant("10000001") +
    Array.from({ length: 30 }, (_, i) => fight(1 + i, "10000001")).join("");
  const bytes = new TextEncoder().encode(text);
  const sent: number[] = [];
  readBatch(
    { files: [{ size: bytes.length }], players: [] },
    (_, start, end) => {
      clock += 200;
      return bytes.slice(start, end);
    },
    (m) => {
      if (m.type !== "partial") return;
      sent.push(clock);
      clock += 300;
    },
    64,
  );
  now.mockRestore();
  expect(sent.length).toBeGreaterThan(1);
  for (let i = 1; i < sent.length; i++)
    expect(
      (sent[i] as number) - (sent[i - 1] as number),
    ).toBeGreaterThanOrEqual(3000);
});

test("the region and version are guessed from the players' home worlds and the fights' dates", () => {
  const read = (text: string) =>
    run([text], Number.POSITIVE_INFINITY).flatMap((m) =>
      m.type === "partial" || m.type === "done" ? [m.guess] : [],
    );
  const log = combatant("10000001") + fight(1, "10000001");
  const guess = { region: "TraditionalChinese", version: "7.3" };
  expect(read(log)).toEqual([guess, guess]);
  // Nobody's world is known, or nobody fought, so there is no date that counts.
  expect(read(log.replaceAll("|FBF|", "|0|")).at(-1)).toBeUndefined();
  expect(read(combatant("10000001")).at(-1)).toBeUndefined();
  // The 7.3 release day itself.
  expect(
    read(log.replaceAll("2026-12-13", "2026-11-17")).at(-1),
  ).toBeUndefined();
});
