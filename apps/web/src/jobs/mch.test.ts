import { expect, test } from "vitest";
import type { OwnStatus } from "../report";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import {
  drift,
  hypercharge,
  queen,
  reassemble,
  tincture,
  wildfire,
} from "./mch";

const AA = 16500;
const CS = 25788;
const HC = 17209;
const BLAZING = 36978;
const HEAT = 7410;
const DRILL = 16498;
const RA = 2876;
const SPLIT = 7411;
const WF = 2878;
const QUEEN = 16501;
const COLLIDER = 25787;
const GCDS = [AA, CS, BLAZING, HEAT, DRILL, SPLIT, 16497, 7412, 7413];
const mch = (
  casts: [number, number][],
  extra: Parameters<typeof jobInputOf>[0] extends infer T
    ? Partial<T>
    : never = {},
  pet: number[] = [],
) => jobInputOf({ job: "MCH", skills: skills(casts, GCDS, pet), ...extra });

test("Air Anchor and Chain Saw drift on their own cooldowns", () => {
  const ok = drift(
    mch([
      [AA, 0],
      [AA, 40000],
      [CS, 5000],
      [CS, 65000],
    ]),
  );
  expect(ok.findings).toEqual([]);
  const late = drift(
    mch([
      [AA, 0],
      [AA, 47000],
      [CS, 5000],
      [CS, 66000],
    ]),
  );
  expect(late.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.drift",
      impact: 7000,
      params: { action: AA, count: 1, totalMs: 7000, worstMs: 7000 },
    }),
  ]);
});

const burst = (at: number, n: number): [number, number][] => [
  [HC, at],
  ...Array.from({ length: n }, (_, i): [number, number] => [
    BLAZING,
    at + 600 + i * 1500,
  ]),
];

test("Hypercharge windows with five GCDs meet the goal", () => {
  const r = hypercharge(
    mch([...burst(10000, 5), ...burst(130000, 5)], { durationMs: 300000 }),
  );
  expect(r.goals).toEqual([
    expect.objectContaining({
      key: "job.MCH.hypercharge",
      actual: 5,
      target: 5,
    }),
  ]);
  expect(r.findings).toEqual([]);
});

test("a short Hypercharge window is a finding sized by the missing GCDs", () => {
  const r = hypercharge(
    mch([...burst(10000, 5), ...burst(130000, 3)], { durationMs: 300000 }),
  );
  expect(r.goals[0]?.actual).toBe(4);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.hypercharge",
      severity: "medium",
      fromMs: 130000,
      toMs: 140000,
      evidence: [130000],
      impact: 2,
      params: { windows: 2, short: 1, missing: 2, worstGcds: 3 },
    }),
  ]);
});

test("Hypercharge windows cut by the pull's end, a death or downtime are not counted", () => {
  expect(
    hypercharge(mch(burst(115000, 2), { durationMs: 120000 })).goals,
  ).toEqual([]);
  expect(
    hypercharge(
      mch(burst(50000, 2), { dead: [[52000, 70000]], deaths: [52000] }),
    ).goals,
  ).toEqual([]);
  expect(
    hypercharge(mch(burst(50000, 2), { downtime: [[55000, 70000]] })).goals,
  ).toEqual([]);
});

test("the Hypercharge window counts Heat Blast as well as Blazing Shot (boundary at 10 s)", () => {
  const r = hypercharge(
    mch([
      [HC, 0],
      [HEAT, 1000],
      [HEAT, 3000],
      [BLAZING, 5000],
      [BLAZING, 7000],
      [BLAZING, 10000],
      [BLAZING, 10001],
    ]),
  );
  expect(r.goals[0]?.actual).toBe(5);
});

const ra = (cast: number, use: number | undefined, span: [number, number]) =>
  mch(
    use === undefined
      ? [[RA, cast]]
      : [
          [RA, cast],
          [DRILL, use],
        ],
    {
      effects: [effect(851, [span])],
    },
  );

test("Reassemble on Drill is a good use", () => {
  const r = reassemble(ra(1000, 3000, [1000, 3000]));
  expect(r.findings).toEqual([]);
  expect(r.goals[0]).toMatchObject({
    key: "job.MCH.reassemble",
    actual: 100,
    target: 100,
  });
});

test("Reassemble on a combo GCD is a bad use", () => {
  const r = reassemble(ra(1000, undefined, [1000, 3000]));
  expect(r.goals[0]?.actual).toBe(0);
  const bad = reassemble(
    mch(
      [
        [RA, 1000],
        [SPLIT, 3000],
      ],
      { effects: [effect(851, [[1000, 3000]])] },
    ),
  );
  expect(bad.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.reassembleGcd",
      severity: "minor",
      evidence: [3000],
      params: { bad: 1, uses: 1 },
    }),
  ]);
});

test("Reassemble that expires unused is a dropped use unless the player died", () => {
  const dropped = reassemble(ra(1000, undefined, [1000, 6000]));
  expect(dropped.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.reassembleDropped",
      severity: "medium",
      fromMs: 1000,
      toMs: 6000,
      params: { dropped: 1, uses: 1 },
    }),
  ]);
  const died = reassemble(
    mch([[RA, 1000]], {
      effects: [effect(851, [[1000, 3000]])],
      dead: [[3000, 20000]],
      deaths: [3000],
    }),
  );
  expect(died.findings).toEqual([]);
  expect(died.goals).toEqual([]);
});

const OH = 2688;
const stack = (at: number, count: number): OwnStatus => ({
  kind: "add",
  effectId: 861,
  self: false,
  targetId: "40000001",
  at,
  durationMs: 10000,
  count,
});
// A Wildfire cast at `at` and `n` weaponskills landing 600 ms apart after it.
const wf = (at: number, n: number, gap = 1500): [number, number][] => [
  [WF, at],
  ...Array.from({ length: n }, (_, i): [number, number] => [
    BLAZING,
    at + 600 + i * gap,
  ]),
];
const hc = (at: number) => ({
  effects: [effect(OH, [[at + 500, at + 10500]])],
});

test("a Wildfire window under Hypercharge with five weaponskills meets the goal", () => {
  const r = wildfire(mch(wf(10000, 5), hc(10000)));
  expect(r.goals[0]).toMatchObject({
    key: "job.MCH.wildfire",
    actual: 100,
    target: 100,
  });
  expect(r.findings).toEqual([]);
});

test("a Hypercharge window with four hits is one short of the target 5", () => {
  const r = wildfire(mch(wf(10000, 4), hc(10000)));
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.wildfire",
      severity: "minor",
      confidence: "verified",
      fromMs: 10000,
      toMs: 20000,
      evidence: [10000],
      impact: 1,
      params: { windows: 1, short: 1, missing: 1, worstHits: 4 },
    }),
  ]);
});

test("hits are the larger of the 26 stack count and the weaponskills that landed", () => {
  const stacks = [stack(10800, 0), stack(12000, 1), stack(13000, 6)];
  const r = wildfire(mch(wf(10000, 3), { ...hc(10000), statusEvents: stacks }));
  expect(r.findings).toEqual([]);
});

test("weaponskills count only on the Wildfire target, after the cast and up to 10 s (boundary)", () => {
  const base = wf(10000, 3);
  const edge = [
    ...base,
    [BLAZING, 20000] as [number, number],
    [BLAZING, 10000] as [number, number],
  ];
  expect(wildfire(mch(edge, hc(10000))).findings[0]?.params).toMatchObject({
    worstHits: 4,
  });
  const marked = skills([...base, [BLAZING, 12000]], GCDS).map((s) => ({
    ...s,
    enemies: s.times.map((at) => (at === 12000 ? ["40000002"] : ["40000001"])),
  }));
  const other = jobInputOf({ job: "MCH", skills: marked, ...hc(10000) });
  expect(wildfire(other).findings[0]?.params).toMatchObject({ worstHits: 3 });
});

test("without Hypercharge the target is what fits in 10 s and a finding is only estimated", () => {
  const ok = wildfire(mch(wf(10000, 4, 2400)));
  expect(ok.findings).toEqual([]);
  const short = wildfire(mch(wf(10000, 3, 2400)));
  expect(short.findings).toEqual([
    expect.objectContaining({
      confidence: "estimated",
      impact: 1,
      params: { windows: 1, short: 1, missing: 1, worstHits: 3 },
    }),
  ]);
  const fast = wildfire(mch(wf(10000, 4, 2000), { gcdMs: 2000 }));
  expect(fast.findings[0]?.params).toMatchObject({ missing: 1 });
});

test("Wildfire windows cut by the pull's end, a death or downtime are not judged", () => {
  expect(wildfire(mch(wf(115000, 2), { durationMs: 120000 })).goals).toEqual(
    [],
  );
  expect(
    wildfire(mch(wf(10000, 2), { dead: [[12000, 40000]], deaths: [12000] }))
      .goals,
  ).toEqual([]);
  expect(
    wildfire(mch(wf(10000, 2), { downtime: [[15000, 30000]] })).goals,
  ).toEqual([]);
});

test("a Queen that ends with Crowned Collider is fine, one without it is not", () => {
  const ok = queen(
    mch(
      [
        [QUEEN, 10000],
        [COLLIDER, 30000],
      ],
      { durationMs: 200000 },
      [COLLIDER],
    ),
  );
  expect(ok.goals[0]).toMatchObject({
    key: "job.MCH.queen",
    actual: 100,
    target: 100,
  });
  expect(ok.findings).toEqual([]);
  const miss = queen(
    mch(
      [
        [QUEEN, 10000],
        [QUEEN, 100000],
        [COLLIDER, 120000],
      ],
      { durationMs: 200000 },
      [COLLIDER],
    ),
  );
  expect(miss.goals[0]?.actual).toBe(50);
  expect(miss.findings).toEqual([
    expect.objectContaining({
      key: "job.MCH.queen",
      severity: "medium",
      fromMs: 10000,
      evidence: [10000],
      params: { missed: 1, summons: 2 },
    }),
  ]);
});

test("the Queen window is 17.4 s: a summon that long before the pull ends is judged (boundary)", () => {
  expect(
    queen(mch([[QUEEN, 100000]], { durationMs: 117412 })).goals,
  ).toHaveLength(1);
  expect(queen(mch([[QUEEN, 100000]], { durationMs: 117411 })).goals).toEqual(
    [],
  );
});

test("a Queen cut by the pull's end or by a death is not counted", () => {
  expect(queen(mch([[QUEEN, 100000]], { durationMs: 110000 })).goals).toEqual(
    [],
  );
  expect(
    queen(mch([[QUEEN, 10000]], { dead: [[15000, 60000]], deaths: [15000] }))
      .goals,
  ).toEqual([]);
});

test("the Tincture goal counts Medicated windows, with no finding", () => {
  const r = tincture(
    mch([], {
      effects: [
        effect(49, [
          [0, 30000],
          [300000, 330000],
        ]),
      ],
      durationMs: 400000,
    }),
  );
  expect(r).toEqual({
    goals: [
      expect.objectContaining({
        key: "job.MCH.tincture",
        actual: 2,
        target: 2,
        unit: "count",
      }),
    ],
    findings: [],
  });
});
