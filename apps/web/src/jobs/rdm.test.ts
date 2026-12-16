import { expect, test } from "vitest";
import { effect, skills } from "../rotation/test-fixtures";
import { jobInputOf } from "./fixture";
import { dualcast, meleeCombos } from "./rdm";

const input = (id: number, at = 2000) =>
  jobInputOf({
    job: "RDM",
    effects: [effect(1249, [[1000, at]])],
    skills: skills([[id, at]], [id]),
  });
test("Dualcast on a short spell is wasted; a long spell consumes it correctly", () => {
  expect(dualcast(input(37004)).findings[0]).toMatchObject({
    key: "job.RDM.dualcastWasted",
    fromMs: 2000,
    impact: 1,
    evidence: [2000],
  });
  expect(dualcast(input(25855)).findings).toEqual([]);
});
test("Dualcast expiry requires an observed end and an active opportunity", () => {
  expect(dualcast(input(0)).findings[0]?.key).toBe("job.RDM.dualcastExpired");
  expect(dualcast({ ...input(0), active: [] }).findings).toEqual([]);
  expect(
    dualcast(
      jobInputOf({ job: "RDM", effects: [effect(1249, [[119000, 120000]])] }),
    ).findings,
  ).toEqual([]);
});
test("Melee finisher avoids overwriting the sole proc when mana is balanced", () => {
  const i = jobInputOf({
    job: "RDM",
    effects: [effect(1234, [[0, 20000]])],
    skills: skills(
      [
        [7527, 16000],
        [7528, 17500],
        [7529, 19000],
        [7525, 20000],
        [16530, 22500],
        [25858, 25000],
      ],
      [7527, 7528, 7529, 7525, 16530, 25858],
    ),
  });
  expect(meleeCombos(i).findings[0]).toMatchObject({
    key: "job.RDM.meleeFinisher",
    confidence: "estimated",
    fromMs: 16000,
    toMs: 25000,
  });
  expect(
    meleeCombos({ ...i, row: { ...i.row, effects: [] } }).findings,
  ).toEqual([]);
});

test("the short spell at Dualcast's gain timestamp creates it instead of consuming it", () => {
  const i = jobInputOf({
    job: "RDM",
    effects: [effect(1249, [[1000, 3500]])],
    skills: skills(
      [
        [37004, 1000],
        [25855, 3500],
      ],
      [37004, 25855],
    ),
  });
  expect(dualcast(i).findings).toEqual([]);
});

test("Dualcast expiry on death and a buff truncated by the pull are forgiven", () => {
  const i = input(0);
  expect(dualcast({ ...i, deaths: [2000] }).findings).toEqual([]);
  expect(
    dualcast({
      ...i,
      active: [
        [0, 1500],
        [3000, 120000],
      ],
    }).findings,
  ).toEqual([]);
});
test("Dualcast includes its consumed endpoint and escalates repeated waste", () => {
  const i = jobInputOf({
    job: "RDM",
    effects: [
      effect(1249, [
        [0, 2000],
        [3000, 5000],
        [6000, 8000],
      ]),
    ],
    skills: skills(
      [
        [37004, 2000],
        [37004, 5000],
        [37004, 8000],
      ],
      [37004],
    ),
  });
  expect(dualcast(i).findings).toHaveLength(3);
  expect(dualcast(i).findings.every((f) => f.severity === "medium")).toBe(true);
});
test("a melee finisher is checked only after Resolution and while active", () => {
  const i = jobInputOf({
    job: "RDM",
    effects: [effect(1234, [[0, 20000]])],
    skills: skills(
      [
        [7527, 16000],
        [7525, 20000],
        [25858, 25000],
      ],
      [7527, 7525, 25858],
    ),
  });
  expect(meleeCombos({ ...i, deaths: [18000] }).findings).toEqual([]);
  expect(meleeCombos({ ...i, active: [] }).findings).toEqual([]);
  expect(
    meleeCombos({
      ...i,
      row: {
        ...i.row,
        skills: i.row.skills.filter((s) => s.actionId !== 25858),
      },
    }).findings,
  ).toEqual([]);
});

test("at the mana cap the correct finisher can fish for the missing higher-mana proc", () => {
  const cs: [number, number][] = Array.from({ length: 50 }, (_, k) => [
    37004,
    k * 2500,
  ]);
  cs.push(
    [16528, 125000],
    [25855, 127500],
    [7527, 130000],
    [7528, 131500],
    [7529, 133000],
    [7526, 135000],
    [16530, 137500],
    [25858, 140000],
  );
  const i = jobInputOf({
    job: "RDM",
    durationMs: 150000,
    effects: [effect(1235, [[129000, 141000]])],
    skills: skills(
      cs,
      [37004, 16528, 25855, 7527, 7528, 7529, 7526, 16530, 25858],
    ),
  });
  expect(meleeCombos(i).findings[0]).toMatchObject({
    key: "job.RDM.meleeFinisher",
    fromMs: 130000,
    toMs: 140000,
  });
});

test("a broken melee chain does not produce a finisher recommendation", () => {
  const cs: [number, number][] = [
    [7527, 16000],
    [7528, 17500],
    [37004, 19000],
    [7525, 22000],
    [16530, 24500],
    [25858, 27000],
  ];
  const i = jobInputOf({
    job: "RDM",
    effects: [effect(1234, [[0, 30000]])],
    skills: skills(
      cs,
      cs.map((c) => c[0]),
    ),
  });
  expect(meleeCombos(i).findings).toEqual([]);
});
