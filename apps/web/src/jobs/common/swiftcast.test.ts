import { expect, test } from "vitest";
import { effect, skills } from "../../rotation/test-fixtures";
import { jobInputOf } from "../fixture";
import { swiftcast } from "./swiftcast";

const WHM = (spans: [number, number][], casts: [number, number][], o = {}) =>
  jobInputOf({
    job: "WHM",
    effects: [effect(167, spans)],
    skills: skills(
      casts,
      casts.map(([id]) => id),
    ),
    ...o,
  });

test("a spell with a cast time under Swiftcast is a good use", () => {
  const r = swiftcast.modules[0]?.(WHM([[1000, 6000]], [[25859, 3000]]));
  expect(r?.findings).toEqual([]);
  expect(r?.goals[0]).toMatchObject({
    key: "common.swiftcast.use",
    actual: 100,
    target: 100,
  });
});

test("a Swiftcast that no cast-time spell consumed is one major finding", () => {
  const r = swiftcast.modules[0]?.(
    WHM(
      [[1000, 6000]],
      [
        [119, 8000],
        [16531, 3000],
      ],
    ),
  );
  expect(r?.findings).toEqual([
    {
      job: "WHM",
      key: "common.swiftcast.unused",
      severity: "major",
      confidence: "verified",
      fromMs: 1000,
      toMs: 6000,
      evidence: [1000],
      impact: 1,
      params: {},
      source: "core/modules/Swiftcast.tsx",
    },
  ]);
  expect(r?.goals[0]?.actual).toBe(0);
});

test("the cast at the removal's own timestamp still counts (SAME-TIMESTAMP)", () => {
  const r = swiftcast.modules[0]?.(WHM([[1000, 6000]], [[25859, 6000]]));
  expect(r?.findings).toEqual([]);
});

test("an instant action does not consume it", () => {
  // Afflatus Solace (16531) is already instant.
  const r = swiftcast.modules[0]?.(WHM([[1000, 6000]], [[16531, 3000]]));
  expect(r?.findings.map((f) => f.key)).toEqual(["common.swiftcast.unused"]);
});

test("unused at the very end of the pull or while unable to act is not flagged", () => {
  const end = swiftcast.modules[0]?.(
    WHM([[118000, 120000]], [], { durationMs: 120000 }),
  );
  expect(end?.findings).toEqual([]);
  const dead = swiftcast.modules[0]?.(
    WHM([[10000, 13000]], [], { dead: [[10000, 60000]], deaths: [13000] }),
  );
  expect(dead?.findings).toEqual([]);
  const live = swiftcast.modules[0]?.(WHM([[10000, 20000]], []));
  expect(live?.findings).toHaveLength(1);
});

test("jobs without Swiftcast and pulls without it return nothing", () => {
  const war = jobInputOf({ job: "WAR", effects: [effect(167, [[0, 5000]])] });
  expect(swiftcast.modules[0]?.(war)).toEqual({ goals: [], findings: [] });
  expect(swiftcast.modules[0]?.(WHM([], []))).toEqual({
    goals: [],
    findings: [],
  });
});

const RDM = (id: number, extra: ReturnType<typeof effect>[] = []) =>
  jobInputOf({
    job: "RDM",
    effects: [effect(167, [[1000, 6000]]), ...extra],
    skills: skills([[id, 3000]], [id]),
  });

test("RDM: Swiftcast on a short spell is a medium finding naming the spell", () => {
  const f = swiftcast.modules[0]?.(RDM(7503)).findings;
  expect(f).toMatchObject([
    {
      key: "common.swiftcast.badSpell",
      severity: "medium",
      fromMs: 1000,
      toMs: 6000,
      evidence: [3000],
      params: { actionId: 7503 },
    },
  ]);
  expect(swiftcast.modules[0]?.(RDM(25855)).findings).toEqual([]);
});

test("RDM: a spell Dualcast or Acceleration already made instant does not count", () => {
  const dual = effect(1249, [[2000, 3000]]);
  // Dualcast on Jolt: Swiftcast was not consumed, so the window is unused.
  expect(swiftcast.modules[0]?.(RDM(7503, [dual])).findings[0]?.key).toBe(
    "common.swiftcast.unused",
  );
  // Acceleration only covers Verthunder III, Veraero III and Impact.
  const accel = effect(1238, [[2000, 3000]]);
  expect(swiftcast.modules[0]?.(RDM(25855, [accel])).findings[0]?.key).toBe(
    "common.swiftcast.unused",
  );
  expect(swiftcast.modules[0]?.(RDM(7523, [accel])).findings).toEqual([]);
  // Dualcast gained at the cast's own timestamp is that cast's product, not a consumer of it.
  const gained = effect(1249, [[3000, 9000]]);
  expect(swiftcast.modules[0]?.(RDM(25855, [gained])).findings).toEqual([]);
});

test("PCT: Rainbow Drip under Rainbow Bright does not count", () => {
  const i = (bright: boolean) =>
    jobInputOf({
      job: "PCT",
      effects: [
        effect(167, [[1000, 6000]]),
        ...(bright ? [effect(3679, [[0, 3000]])] : []),
      ],
      skills: skills([[34688, 3000]], [34688]),
    });
  expect(swiftcast.modules[0]?.(i(false)).findings).toEqual([]);
  expect(swiftcast.modules[0]?.(i(true)).findings[0]?.key).toBe(
    "common.swiftcast.unused",
  );
});
