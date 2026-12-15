import { expect, test } from "vitest";
import { actionKind } from "./actions";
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
  action = "7",
  enemy = "40000001",
) => {
  const tail = Array<string>(30).fill("0");
  tail[22] = "1";
  tail[23] = owner;
  const pairs = [flags, `${amount.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${at(ms)}|${source}|S|${action}|A|${enemy}|T|${[...pairs, ...tail].join("|")}|c`;
};
const job = (id: string, code: string) =>
  `03|${at(0)}|${id}|N|${code}|64|0000|FBF|W|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c`;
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

test("hits without others' buffs leave no rows; lines outside the window do not count", () => {
  const out = run(
    add(0, "756", "10000002", "10000001"),
    hit(500, "10000001", 1000), // before the window
    start(1000),
    add(1000, "312", "10000001", "10000002"), // Battle Litany: a crit buff, and this hit is not critical
    hit(1500, "10000002", 1000),
    end(3000),
  );
  expect(out).toEqual([
    {
      windowId: 3,
      startMs: Date.parse("2026-12-13T12:00:01+08:00"),
      endMs: Date.parse("2026-12-13T12:00:03+08:00"),
      rows: [],
      // One hit, no critical: (0 - 0.1) / 1 is below the 5% floor.
      rates: [{ actor: "10000002", critical: 0.05, direct: 0 }],
    },
  ]);
});

test("critical and direct hits under rate buffs credit those buffs by their share of the rate", () => {
  const P1 = "10000001";
  const BRD = "10000002";
  const DRG = "10000003";
  const [out] = run(
    start(0),
    add(1000, "312", DRG, P1), // Battle Litany +10% critical
    add(1000, "8D", BRD, P1), // Battle Voice +20% direct
    hit(2000, P1, 1000, "", "6003"), // critical direct hit under both
    hit(3000, P1, 1000), // neither outcome: rate buffs get nothing
    hit(12000, P1, 1000, "", "2003"),
    hit(13000, P1, 1000, "", "2003"),
    hit(14000, P1, 1000, "", "4003"),
    hit(15000, P1, 1000),
    end(20000),
  );
  // Six hits: 3 critical with 0.2 of added rate, 2 direct with 0.4.
  const crit = (3 - 0.2) / 6;
  const direct = (2 - 0.4) / 6;
  const m = 1.35 + crit;
  const wCrit = Math.log(m / (1 + (crit / (crit + 0.1)) * (m - 1)));
  const wDirect = Math.log(1.25 / (1 + (direct / (direct + 0.2)) * 0.25));
  const added = 1000 - 1000 / Math.exp(wCrit + wDirect);
  const toDrg = (added * wCrit) / (wCrit + wDirect);
  const toBrd = (added * wDirect) / (wCrit + wDirect);
  expect(out?.rates).toEqual([{ actor: P1, critical: crit, direct }]);
  expect(out?.rows.map((r) => r.actor)).toEqual([P1, BRD, DRG]);
  const [p1, brd, drg] = out?.rows ?? [];
  expect(p1?.external).toBeCloseTo(toDrg + toBrd, 9);
  expect(brd?.given).toBeCloseTo(toBrd, 9);
  expect(drg?.given).toBeCloseTo(toDrg, 9);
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
  expect(out?.rows.map((r) => r.actor)).toEqual([RDM, AST]);
  expect(out?.rows[0]?.external).toBeCloseTo(given, 9);
  expect(out?.rows[1]?.given).toBeCloseTo(given, 9);
});

test("a crit buff is credited its share of each critical hit's extra damage (expected value)", () => {
  // 100 hits under Battle Litany: 20 critical at 145, 80 normal at 100. Own rate (20 - 10) / 100 = 10%, so the
  // multiplier is 1.45 and Litany owns half of each crit's extra 45: 20 x 22.5 = 450 = 10900 - 10450 expected without it.
  const lines = [start(0), add(500, "312", "10000002", "10000001")];
  for (let i = 0; i < 100; i++)
    lines.push(
      i < 20
        ? hit(1000 + i * 50, "10000001", 145, "", "2003")
        : hit(1000 + i * 50, "10000001", 100),
    );
  const [out] = run(...lines, end(20000));
  expect(out?.rates[0]?.critical).toBeCloseTo(0.1, 12);
  expect(out?.rows[0]?.external).toBeCloseTo(450, 9);
  expect(out?.rows[1]?.given).toBeCloseTo(450, 9);
});

test("guaranteed hits stay out of the own rate, and a crit buff on one counts as rate x (multiplier - 1)", () => {
  const WAR = "10000001";
  const MCH = "10000002";
  const DRG = "10000003";
  const lines = [
    start(0),
    add(100, "312", DRG, WAR),
    add(100, "353", MCH, MCH),
  ];
  // Inner Chaos (16465): always a critical direct hit.
  for (let i = 0; i < 4; i++)
    lines.push(hit(1000 + i * 100, WAR, 2000, "", "6003", "4051"));
  for (let i = 0; i < 10; i++)
    lines.push(hit(2000 + i * 100, WAR, 1000, "", i < 3 ? "2003" : "3"));
  // Under Reassembled a GCD (Heated Split Shot 7411) is guaranteed; an ability (Gauss Round 2874) is not.
  expect([actionKind(7411), actionKind(2874)]).toEqual(["gcd", "ogcd"]);
  lines.push(hit(3000, MCH, 1000, "", "6003", "1CF3"));
  lines.push(hit(3100, MCH, 1000, "", "6003", "B3A"));
  lines.push(hit(3200, MCH, 1000));
  const [out] = run(...lines, end(9000));
  // WAR: 10 random hits, 3 critical, 1.0 of rate added by Litany.
  const p = (3 - 1) / 10;
  const m = 1.35 + p;
  expect(out?.rates).toEqual([
    { actor: WAR, critical: p, direct: 0 },
    { actor: MCH, critical: 0.5, direct: 0.5 },
  ]);
  const sure = 4 * (2000 - 2000 / (1 + 0.1 * (m - 1)));
  const random = 3 * (1000 - (1000 * (1 + (p / (p + 0.1)) * (m - 1))) / m);
  const drg = out?.rows.find((r) => r.actor === DRG);
  expect(drg?.given).toBeCloseTo(sure + random, 9);
});

test("debuffs on the enemy credit their source for hits on that enemy only; single-target buffs are tallied apart", () => {
  const SAM = "10000001";
  const MCH = "10000002";
  const NIN = "10000003";
  const AST = "10000004";
  const SCH = "10000005";
  const DNC = "10000006";
  const [out] = run(
    job(SAM, "22"), // Samurai (34): melee
    job(MCH, "1F"), // Machinist (31): ranged
    start(0),
    add(100, "F09", NIN, "40000001"), // Dokumori on enemy 1
    add(100, "4C5", SCH, "40000001"), // Chain Stratagem on enemy 1
    add(100, "F2F", AST, SAM), // the Balance on a melee: 6%
    add(100, "F2F", AST, MCH), // the Balance on a ranged job: 3%
    add(100, "839", DNC, MCH), // Standard Finish from the dancer partner
    hit(1000, SAM, 1060 * 1.05), // enemy 1, not critical: Dokumori and the card
    hit(1100, SAM, 1000, "", "3", "7", "40000002"), // enemy 2: only the card
    hit(1200, MCH, 1000),
    end(9000),
  );
  const rows = new Map(out?.rows.map((r) => [r.actor, r]));
  const sam1 = split(
    1060 * 1.05,
    [
      [NIN, 0.05],
      [AST, 0.06],
    ],
    SAM,
  );
  const sam2 = split(1000, [[AST, 0.06]], SAM);
  const mch = split(
    1000,
    [
      [AST, 0.03],
      [DNC, 0.05],
      [NIN, 0.05],
    ],
    MCH,
  );
  const part = (parts: readonly (readonly [string, number])[], who: string) =>
    parts.find(([s]) => s === who)?.[1] ?? 0;
  expect(rows.get(NIN)?.given).toBeCloseTo(part(sam1, NIN) + part(mch, NIN), 9);
  expect(rows.get(SCH)).toBeUndefined(); // no critical hit
  expect(rows.get(AST)?.given).toBeCloseTo(
    part(sam1, AST) + part(sam2, AST) + part(mch, AST),
    9,
  );
  expect(rows.get(SAM)?.single).toBeCloseTo(
    part(sam1, AST) + part(sam2, AST),
    9,
  );
  expect(rows.get(MCH)?.single).toBeCloseTo(part(mch, AST) + part(mch, DNC), 9);
  expect(rows.get(MCH)?.external).toBeCloseTo(
    part(mch, AST) + part(mch, DNC) + part(mch, NIN),
    9,
  );
});

test("Chain Stratagem on the enemy counts as critical rate for hits on it", () => {
  const P1 = "10000001";
  const SCH = "10000005";
  const [out] = run(
    start(0),
    add(100, "4C5", SCH, "40000001"),
    hit(1000, P1, 1000, "", "2003"), // critical, under Chain Stratagem
    hit(1100, P1, 1000, "", "3", "7", "40000002"), // other enemy: no debuff
    end(9000),
  );
  // Own rate: (1 critical - 0.1 added) / 2 hits.
  const p = (1 - 0.1) / 2;
  const m = 1.35 + p;
  const g = m / (1 + (p / (p + 0.1)) * (m - 1));
  expect(out?.rates[0]?.critical).toBeCloseTo(p, 12);
  expect(out?.rows.find((r) => r.actor === SCH)?.given).toBeCloseTo(
    1000 - 1000 / g,
    9,
  );
});

test("Devilment counts as single-target crit and direct rate; the Spear gives a melee 3%; a removed debuff stops", () => {
  const SAM = "10000001";
  const DNC = "10000006";
  const AST = "10000004";
  const NIN = "10000003";
  const [out] = run(
    job(SAM, "22"),
    start(0),
    add(100, "721", DNC, SAM),
    add(100, "F31", AST, SAM), // the Spear on a melee: 3%
    add(100, "F09", NIN, "40000001"),
    remove(500, "F09", NIN, "40000001"),
    hit(1000, SAM, 1000, "", "6003"), // critical direct hit: Devilment, the Spear; Dokumori is gone
    hit(1100, SAM, 1000),
    end(9000),
  );
  const rows = new Map(out?.rows.map((r) => [r.actor, r]));
  expect(rows.get(NIN)).toBeUndefined();
  // Own rates: (1 - 2 x 0.2) / 2 for both outcomes.
  const p = 0.3;
  const m = 1.35 + p;
  const wc = Math.log(m / (1 + (p / (p + 0.2)) * (m - 1)));
  const wd = Math.log(1.25 / (1 + (p / (p + 0.2)) * 0.25));
  const ws = Math.log1p(0.03);
  const first = (1000 - 1000 / Math.exp(wc + wd + ws)) / (wc + wd + ws);
  const second = 1000 - 1000 / 1.03;
  expect(rows.get(DNC)?.given).toBeCloseTo(first * (wc + wd), 9);
  expect(rows.get(AST)?.given).toBeCloseTo(first * ws + second, 9);
  expect(rows.get(SAM)?.single).toBeCloseTo(rows.get(SAM)?.external ?? 0, 9);
});
