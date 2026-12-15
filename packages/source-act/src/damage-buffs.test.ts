import { expect, test } from "vitest";
import { windowsOf } from "./test-log";

const at = (ms: number) =>
  `2026-12-13T12:00:${String(Math.floor(ms / 1000)).padStart(2, "0")}.${String(ms % 1000).padStart(3, "0")}0000+08:00`;
const start = (ms: number) => `260|${at(ms)}|1|1|1|1|c`;
const end = (ms: number) => `260|${at(ms)}|0|0|1|1|c`;
// A 21 damage line of amount (< 65536) on an enemy; owner is field 45.
const hit = (
  ms: number,
  source: string,
  amount: number,
  owner = "",
  flags = "3",
) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = owner;
  const pairs = [flags, `${amount.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${at(ms)}|${source}|S|7|A|40000001|T|${[...pairs, ...tail].join("|")}|c`;
};
const add = (ms: number, effect: string, source: string, target: string) =>
  `26|${at(ms)}|${effect}|E|10.00|${source}|S|${target}|P|00|1|1|c`;
const remove = (ms: number, effect: string, source: string, target: string) =>
  `30|${at(ms)}|${effect}|E|0.00|${source}|S|${target}|P|00|1|1|c`;
const run = (...lines: string[]) => windowsOf("buffShares", lines);

// The parts other actors' buffs added to one hit: [source, part] by ln(1 + increase).
const split = (amount: number, buffs: [string, number][], actor: string) => {
  const product = buffs.reduce((p, [, b]) => p * (1 + b), 1);
  const weights = buffs.reduce((w, [, b]) => w + Math.log1p(b), 0);
  const added = amount - amount / product;
  return buffs
    .filter(([source]) => source !== actor)
    .map(([source, b]) => [source, (added * Math.log1p(b)) / weights] as const);
};

test("damage buffs from others split each hit; own buffs, removals by the source and replacements count", () => {
  const P1 = "10000001";
  const P2 = "10000002";
  const P3 = "10000003";
  const [out] = run(
    start(0),
    add(1000, "756", P2, P1), // Divination 6% from P2
    add(1000, "756", P2, P2),
    add(2000, "A27", P3, P1), // Arcane Circle 3% from P3
    hit(3000, P1, 10000),
    hit(4000, P2, 1000), // only its own Divination: nothing external
    remove(5000, "756", P2, P1),
    hit(6000, P1, 1000),
    remove(7000, "A27", P2, P1), // not the source that applied it
    hit(8000, "40000099", 1000, P1), // a pet's hit uses its owner's buffs
    add(9000, "756", P3, P1), // replaces nothing: Divination from P2 is gone
    hit(9500, P1, 1000),
    hit(13000, P1, 1000), // Arcane Circle ended at 12 s, Divination runs to 19 s
    end(20000),
  );
  const expected = new Map<string, { external: number; given: number }>();
  const credit = (amount: number, buffs: [string, number][], actor = P1) => {
    for (const [source, part] of split(amount, buffs, actor)) {
      const a = expected.get(actor) ?? { external: 0, given: 0 };
      a.external += part;
      expected.set(actor, a);
      const s = expected.get(source) ?? { external: 0, given: 0 };
      s.given += part;
      expected.set(source, s);
    }
  };
  credit(10000, [
    [P2, 0.06],
    [P3, 0.03],
  ]);
  credit(1000, [[P3, 0.03]]);
  credit(1000, [[P3, 0.03]]);
  credit(1000, [
    [P3, 0.06],
    [P3, 0.03],
  ]);
  credit(1000, [[P3, 0.06]]);
  expect(out?.windowId).toBe(1);
  expect(out?.rows.map((r) => r.actor)).toEqual([P1, P2, P3]);
  for (const row of out?.rows ?? []) {
    const want = expected.get(row.actor);
    expect(row.external).toBeCloseTo(want?.external ?? 0, 9);
    expect(row.given).toBeCloseTo(want?.given ?? 0, 9);
  }
  // What is taken from attackers is what buffers are given.
  const sum = (k: "external" | "given") =>
    (out?.rows ?? []).reduce((s, r) => s + r[k], 0);
  expect(sum("external")).toBeCloseTo(sum("given"), 9);
});

test("hits without others' buffs and other statuses leave no rows; lines outside the window do not count", () => {
  const out = run(
    add(0, "756", "10000002", "10000001"),
    hit(500, "10000001", 1000), // before the window
    start(1000),
    add(1000, "312", "10000002", "10000001"), // Battle Litany: not a damage percentage
    hit(1500, "10000002", 1000),
    end(3000),
  );
  expect(out).toEqual([
    {
      windowId: 3,
      startMs: Date.parse("2026-12-13T12:00:01+08:00"),
      endMs: Date.parse("2026-12-13T12:00:03+08:00"),
      rows: [],
    },
  ]);
});

test("the Red Mage's own Embolden (4D7, 5%) counts only for magic hits when others' shares are split", () => {
  const RDM = "10000001";
  const AST = "10000002";
  const [out] = run(
    start(0),
    add(1000, "4D7", RDM, RDM),
    add(1000, "756", AST, RDM),
    hit(2000, RDM, 1060, "", "720003"), // Fleche: piercing, only Divination applies
    hit(3000, RDM, 1113, "", "750003"), // Enchanted Riposte: magic, both apply
    end(9000),
  );
  const physical = split(1060, [[AST, 0.06]], RDM);
  const magic = split(
    1113,
    [
      [RDM, 0.05],
      [AST, 0.06],
    ],
    RDM,
  );
  const given = (physical[0]?.[1] ?? 0) + (magic[0]?.[1] ?? 0);
  expect(physical[0]?.[1]).toBeCloseTo(60, 9);
  expect(out?.rows.map((r) => [r.actor, r.external, r.given])).toEqual([
    [RDM, given, 0],
    [AST, 0, given],
  ]);
});
