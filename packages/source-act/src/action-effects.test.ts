import { expect, test } from "vitest";
import { decodeActEvents } from "./events";

const encoder = new TextEncoder();
const time = "2026-12-13T12:34:56.1234567+08:00";
const zeros = (n: number) => Array<string>(n).fill("0");

type Spec = {
  kind?: "21" | "22";
  hp?: [string, string];
  src?: string;
  target?: string;
  action?: string;
  pairs?: string[];
  index?: string;
  count?: string;
  length?: number;
  owner?: string;
};

// Layout per cactbot LogGuide line 21: ids, names, 8 flag/value pairs, then 30 other fields.
function line(spec: Spec = {}): string {
  const pairs = [...(spec.pairs ?? [])];
  while (pairs.length < 16) pairs.push("0");
  const tail = zeros(30);
  [tail[0], tail[1]] = spec.hp ?? ["0", "0"];
  tail[20] = "0000DB6E"; // sequence
  tail[21] = spec.index ?? "0";
  tail[22] = spec.count ?? "1";
  tail[23] = spec.owner ?? "00"; // caster owner id
  const fields = [
    spec.src ?? "10FF0001",
    "Caster",
    spec.action ?? "7",
    "Ability",
    spec.target ?? "40001299",
    "Target",
    ...pairs,
    ...tail,
    "checksum",
  ];
  const cut = spec.length === undefined ? fields : fields.slice(0, spec.length);
  return `${spec.kind ?? "21"}|${time}|${cut.join("|")}\n`;
}

const decode = (...lines: string[]) => [
  ...decodeActEvents([encoder.encode(lines.join(""))]),
];
const effectsOf = (item: ReturnType<typeof decode>[number]) => {
  if (item.type !== "event" || item.event.type !== "action-effect") {
    throw new Error("not an action effect");
  }
  return item.event;
};

test("a single damaging hit becomes a typed action effect", () => {
  const items = decode(line({ pairs: ["750003", "4620000", "1B", "F678000"] }));
  expect(items).toHaveLength(1);
  expect(items[0]).toEqual({
    type: "event",
    event: {
      type: "action-effect",
      aoe: false,
      lineNumber: 1,
      byteOffset: 0,
      timestamp: time,
      sourceId: "10FF0001",
      sourceName: "Caster",
      actionId: 7,
      actionName: "Ability",
      targetId: "40001299",
      targetName: "Target",
      targetHp: 0,
      targetMaxHp: 0,
      sourceMp: 0,
      sequence: "0000DB6E",
      targetIndex: 0,
      targetCount: 1,
      effects: [
        {
          kind: "damage",
          outcome: "damage",
          flags: "750003",
          value: "4620000",
          damage: 0x462,
          critical: false,
          directHit: false,
          bonusPercent: 0,
        },
        { kind: "other", flags: "1B", value: "F678000" },
      ],
      checksum: "checksum",
    },
  });
  expect(Object.isFrozen(effectsOf(items[0] as never).effects[0])).toBe(true);
});

test("severity byte marks critical and direct hit; 0x4000 mask uses the three-byte form", () => {
  const e = effectsOf(
    decode(
      line({
        pairs: ["6003", "10000", "4003", "423F400F", "2003", "37120000"],
      }),
    )[0] as never,
  );
  expect(
    e.effects.map((x) =>
      x.kind === "damage" ? [x.damage, x.critical, x.directHit] : x.kind,
    ),
  ).toEqual([
    [1, true, true],
    [999999, false, true],
    [0x3712, true, false],
  ]);
});

test("blocked and parried damage use the documented damage formula", () => {
  const e = effectsOf(
    decode(line({ pairs: ["5", "5000000", "6", "A0000"] }))[0] as never,
  );
  expect(e.effects).toMatchObject([
    { kind: "damage", outcome: "blocked", damage: 0x500 },
    { kind: "damage", outcome: "parried", damage: 0xa },
  ]);
});

test("hallowed mask means no damage figure, not zero", () => {
  const e = effectsOf(decode(line({ pairs: ["3", "1000100"] }))[0] as never);
  expect(e.effects).toMatchObject([
    { kind: "damage", outcome: "damage", damage: undefined },
  ]);
});

test("empty pairs are dropped and a targetless aoe has no effects", () => {
  const e = effectsOf(
    decode(
      line({ kind: "22", target: "E0000000", index: "0", count: "1" }),
    )[0] as never,
  );
  expect(e).toMatchObject({ aoe: true, targetId: "E0000000", effects: [] });
});

test("observed targetless line with index 0 and count 0 is accepted", () => {
  const e = effectsOf(
    decode(line({ target: "E0000000", index: "0", count: "0" }))[0] as never,
  );
  expect(e).toMatchObject({ targetIndex: 0, targetCount: 0, effects: [] });
});

test("multi-target aoe yields one event per target with index and count", () => {
  const events = decode(
    line({
      kind: "22",
      target: "10FF0001",
      index: "0",
      count: "3",
      pairs: ["3", "10000"],
    }),
    line({
      kind: "22",
      target: "10FF0002",
      index: "1",
      count: "3",
      pairs: ["3", "20000"],
    }),
    line({
      kind: "22",
      target: "10FF0003",
      index: "2",
      count: "3",
      pairs: ["3", "30000"],
    }),
  ).map((i) => effectsOf(i));
  expect(
    events.map((e) => [e.targetId, e.targetIndex, e.targetCount, e.lineNumber]),
  ).toEqual([
    ["10FF0001", 0, 3, 1],
    ["10FF0002", 1, 3, 2],
    ["10FF0003", 2, 3, 3],
  ]);
  expect(events.every((e) => e.aoe)).toBe(true);
});

test("fields that do not match the documented layout stay raw with invalid-fields", () => {
  const bad: [string, Spec][] = [
    ["too few fields", { length: 52 }],
    ["non-hex source id", { src: "XYZ" }],
    ["non-hex action id", { action: "" }],
    ["non-hex target id", { target: "123456789" }],
    ["non-hex flags", { pairs: ["zz", "0"] }],
    ["non-hex value", { pairs: ["3", "1G"] }],
    ["non-numeric index", { index: "a" }],
    ["non-hex owner id", { owner: "Q1" }],
    ["index not below count", { index: "1", count: "1" }],
    ["index with zero count", { index: "1", count: "0" }],
  ];
  for (const [name, spec] of bad) {
    for (const kind of ["21", "22"] as const) {
      const items = decode(line({ ...spec, kind }));
      expect(
        items.map((i) => i.type),
        name,
      ).toEqual(["event", "diagnostic"]);
      expect(items[0], name).toMatchObject({ event: { type: "raw" } });
      expect(items[1], name).toEqual({
        type: "diagnostic",
        diagnostic: { code: "invalid-fields", lineNumber: 1, byteOffset: 0 },
      });
    }
  }
});

test("21 and 22 are recognized kinds, so no unknown-record-type", () => {
  const items = decode(line(), line({ kind: "22" }));
  expect(items.every((i) => i.type === "event")).toBe(true);
});

test("every two-chunk split decodes like the whole input", () => {
  const bytes = encoder.encode(
    line({ pairs: ["6003", "423F400F"] }) +
      line({ kind: "22", target: "40000002", pairs: ["4", "5"] }) +
      line({ length: 10 }),
  );
  const whole = [...decodeActEvents([bytes])];
  for (let split = 0; split <= bytes.length; split++) {
    expect([
      ...decodeActEvents([bytes.subarray(0, split), bytes.subarray(split)]),
    ]).toEqual(whole);
  }
});

test("owner id is read from field 45; all-zero or empty means no owner", () => {
  const owners = ["00", "0", "00000000", ""].map(
    (owner) => effectsOf(decode(line({ owner }))[0] as never).ownerId,
  );
  expect(owners).toEqual([undefined, undefined, undefined, undefined]);
  expect(
    effectsOf(decode(line({ owner: "10ff0002" }))[0] as never).ownerId,
  ).toBe("10ff0002");
});

test("effect type 04 is a heal with the damage encoding; target HP is read as logged", () => {
  const e = effectsOf(
    decode(
      line({
        target: "10FF0002",
        pairs: ["4", "1BE90000", "2004", "423F4000"],
        hp: ["78754", "129484"],
      }),
    )[0] as never,
  );
  expect(e.effects).toEqual([
    {
      kind: "heal",
      flags: "4",
      value: "1BE90000",
      amount: 7145,
      critical: false,
    },
    {
      kind: "heal",
      flags: "2004",
      value: "423F4000",
      amount: 0x423f,
      critical: true,
    },
  ]);
  expect([e.targetHp, e.targetMaxHp]).toEqual([78754, 129484]);
  for (const hp of [
    ["", ""],
    ["1.5", "x"],
  ] as [string, string][]) {
    const odd = effectsOf(decode(line({ hp }))[0] as never);
    expect([odd.targetHp, odd.targetMaxHp]).toEqual([undefined, undefined]);
  }
});

test.each(["21", "22"] as const)(
  "%s reads the high flags byte as the normal damage bonus",
  (kind) => {
    for (const bonus of [0, 7, 9, 10, 22, 23, 53, 56, 58, 61, 99]) {
      const flags = (bonus * 0x1000000 + 0x716003).toString(16);
      const event = effectsOf(
        decode(line({ kind, pairs: [flags, "423F400F"] }))[0] as ReturnType<
          typeof decode
        >[number],
      );
      expect(event.effects[0]).toMatchObject({
        damage: 999999,
        critical: true,
        directHit: true,
        bonusPercent: bonus,
      });
    }
    for (const [flags, value] of [
      ["EC710005", "640000"],
      ["F6710006", "640000"],
      ["3A710003", "100"],
    ] as const) {
      const event = effectsOf(
        decode(line({ kind, pairs: [flags, value] }))[0] as ReturnType<
          typeof decode
        >[number],
      );
      expect(event.effects[0]).toMatchObject({ bonusPercent: undefined });
    }
  },
);
