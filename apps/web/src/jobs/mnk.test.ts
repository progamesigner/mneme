import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import {
  blitzUse,
  brotherhoodDrift,
  brotherhoodMissed,
  riddleOfWind,
} from "./mnk";

const ROF = 1181;
const BH = 1185;
const ROW = 2687;
const PB_STATUS = 110;
const PB = 69;
const ELIXIR_BURST = 36948;
const RISING_PHOENIX = 25768;
const BOOTSHINE = 53;
const TRUE_STRIKE = 54;
const SNAP_PUNCH = 56;
const GCDS = [ELIXIR_BURST, RISING_PHOENIX, BOOTSHINE, TRUE_STRIKE, SNAP_PUNCH];

test("two blitzes in a Riddle of Fire window with two charges is correct", () => {
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[10000, 30000]])],
      skills: skills(
        [
          [ELIXIR_BURST, 12000],
          [RISING_PHOENIX, 20000],
        ],
        GCDS,
      ),
    }),
  );
  expect(r.goals[0]).toEqual(
    expect.objectContaining({
      key: "job.MNK.blitz",
      actual: 2,
      target: 2,
      unit: "count",
    }),
  );
  expect(r.findings).toEqual([]);
});

test("a window without a blitz while two charges are ready is a finding", () => {
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[10000, 30000]])],
      skills: skills([[BOOTSHINE, 12000]], GCDS),
    }),
  );
  expect(r.goals[0]?.actual).toBe(0);
  expect(r.goals[0]?.target).toBe(2);
  expect(r.findings).toEqual([
    expect.objectContaining({
      key: "job.MNK.blitz",
      severity: "minor",
      confidence: "estimated",
      fromMs: 10000,
      toMs: 30000,
      evidence: [10000],
      impact: 2,
      params: { missed: 2, windows: 1 },
    }),
  ]);
});

test("Perfect Balance charges spent before the window are not expected inside it", () => {
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[45000, 65000]])],
      skills: skills(
        [
          [PB, 2000],
          [PB, 3000],
          [RISING_PHOENIX, 50000],
        ],
        GCDS,
      ),
    }),
  );
  // The charge from 2 s is back at 42 s, before the window: one charge.
  expect(r.goals[0]?.target).toBe(1);
});

test("a charge that returns in the last 8 seconds of the window is not expected", () => {
  const casts: [number, number][] = [
    [PB, 2000],
    [PB, 3000],
  ];
  // The charge from 2 s is back at 42 s.
  const inTime = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[40000, 60000]])],
      skills: skills(casts, GCDS),
    }),
  );
  expect(inTime.goals[0]?.target).toBe(1);
  const late = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[40000, 48000]])],
      skills: skills(casts, GCDS),
    }),
  );
  expect(late.goals[0]?.target).toBe(0);
  expect(late.findings).toEqual([]);
});

test("a blitz ready at the window start counts as one more to use", () => {
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [
        effect(ROF, [[20000, 40000]]),
        effect(PB_STATUS, [[8000, 14000]]),
      ],
      skills: skills(
        [
          [PB, 8000],
          [BOOTSHINE, 9000],
          [TRUE_STRIKE, 11000],
          [SNAP_PUNCH, 13000],
        ],
        GCDS,
      ),
    }),
  );
  // One charge left plus the prepared blitz.
  expect(r.goals[0]?.target).toBe(2);
});

test("a window the player was mostly dead in is not judged", () => {
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROF, [[10000, 30000]])],
      dead: [[9000, 28000]],
      deaths: [9000],
      skills: skills([], GCDS),
    }),
  );
  expect(r.goals[0]?.target ?? 0).toBe(0);
  expect(r.findings).toEqual([]);
});

test("six missed blitzes are major", () => {
  const spans: [number, number][] = [
    [10000, 30000],
    [130000, 150000],
    [250000, 270000],
    [370000, 390000],
    [490000, 510000],
    [610000, 630000],
  ];
  const r = blitzUse(
    jobInputOf({
      job: "MNK",
      durationMs: 700000,
      effects: [effect(ROF, spans)],
      skills: skills([[BOOTSHINE, 12000]], GCDS),
    }),
  );
  expect(r.findings[0]?.severity).toBe("major");
  expect(r.findings[0]?.params).toEqual({ missed: 12, windows: 6 });
});

const autos = (times: number[]) =>
  skills(
    times.map((t) => [7, t] as [number, number]),
    [],
  );

test("Riddle of Wind with 15 autos meets the goal", () => {
  const times = Array.from({ length: 15 }, (_, i) => 31000 + i * 1000);
  const r = riddleOfWind(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROW, [[30000, 45000]])],
      skills: autos(times),
    }),
  );
  expect(r.goals[0]).toEqual(
    expect.objectContaining({
      key: "job.MNK.riddleOfWind",
      actual: 15,
      target: 15,
    }),
  );
  expect(r.findings).toEqual([]);
});

test("missing autos under Riddle of Wind are a finding; a 16th raises the target", () => {
  const few = riddleOfWind(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROW, [[30000, 45000]])],
      skills: autos([31000, 33000, 35000, 37000, 39000]),
    }),
  );
  expect(few.findings).toEqual([
    expect.objectContaining({
      key: "job.MNK.riddleOfWind",
      severity: "minor",
      fromMs: 30000,
      toMs: 45000,
      impact: 10,
      params: { actual: 5, expected: 15 },
    }),
  ]);
  const many = riddleOfWind(
    jobInputOf({
      job: "MNK",
      effects: [effect(ROW, [[30000, 45000]])],
      skills: autos(Array.from({ length: 16 }, (_, i) => 30500 + i * 900)),
    }),
  );
  expect(many.goals[0]?.target).toBe(16);
});

test("Riddle of Wind cut by downtime, death or the pull's end is not judged", () => {
  for (const o of [
    { downtime: [[35000, 40000]] as [number, number][] },
    { dead: [[40000, 45000]] as [number, number][] },
    { durationMs: 40000 },
  ]) {
    const r = riddleOfWind(
      jobInputOf({
        job: "MNK",
        effects: [effect(ROW, [[30000, 45000]])],
        skills: autos([31000]),
        ...o,
      }),
    );
    expect(r.findings).toEqual([]);
  }
});

const bh = (bhSpan: [number, number], rof: [number, number][]) =>
  jobInputOf({
    job: "MNK",
    effects: [effect(BH, [bhSpan]), effect(ROF, rof)],
  });

test("Brotherhood inside Riddle of Fire is fine", () => {
  const input = bh([20000, 40000], [[20500, 40500]]);
  expect(brotherhoodDrift(input).findings).toEqual([]);
  expect(brotherhoodMissed(input).findings).toEqual([]);
});

test("Brotherhood cast before Riddle of Fire is drift, not missed", () => {
  const input = bh([20000, 40000], [[25000, 45000]]);
  expect(brotherhoodDrift(input).findings).toEqual([
    expect.objectContaining({
      key: "job.MNK.brotherhoodDrift",
      severity: "minor",
      fromMs: 20000,
      params: { drifted: 1 },
    }),
  ]);
  expect(brotherhoodMissed(input).findings).toEqual([]);
});

test("Brotherhood with no Riddle of Fire anywhere near it is missed", () => {
  const input = bh([20000, 40000], [[100000, 120000]]);
  expect(brotherhoodMissed(input).findings).toEqual([
    expect.objectContaining({
      key: "job.MNK.brotherhoodMissed",
      severity: "medium",
      evidence: [20000],
      params: { missed: 1 },
    }),
  ]);
  expect(brotherhoodDrift(input).findings).toEqual([]);
});

test("two missed Brotherhoods are major; the 1.5 s start tolerance holds", () => {
  const two = jobInputOf({
    job: "MNK",
    durationMs: 200000,
    effects: [
      effect(BH, [
        [20000, 40000],
        [140000, 160000],
      ]),
    ],
  });
  expect(brotherhoodMissed(two).findings[0]?.severity).toBe("major");
  expect(
    brotherhoodDrift(bh([20000, 40000], [[21500, 41500]])).findings,
  ).toEqual([]);
});

test("a Brotherhood the player died in is not judged", () => {
  const input = jobInputOf({
    job: "MNK",
    effects: [effect(BH, [[20000, 28000]])],
    deaths: [28000],
    dead: [[28000, 60000]],
  });
  expect(brotherhoodMissed(input).findings).toEqual([]);
});
