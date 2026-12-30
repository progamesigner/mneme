import { MIN_LEVEL } from "../level";
import type { Finding } from "./finding";
import { castsOf, fromLevel, has, jobRules, rulesOf, together } from "./kit";
import { uptime } from "./rules";
import { tinctureOf } from "./tincture";

const r = rulesOf("SAM");
// Gekko and Kasha, which give the buffs, are third combo steps.
const buff = (name: string, status: number) =>
  uptime(r(name, "Buffs.tsx"), { up: [status], target: 95, openerGcds: 3 });
export const samBuffs = fromLevel(
  MIN_LEVEL,
  together(buff("fugetsu", 1298), buff("fuka", 1299)),
);

// The Sen each finisher gives: Setsu, Getsu, Ka.
const SEN = new Map([
  [7480, "setsu"],
  [7481, "getsu"],
  [7484, "getsu"],
  [7482, "ka"],
  [7485, "ka"],
]);
// Iaijutsu and Hagakure spend every Sen.
const SPENDERS = [7489, 7488, 36965, 7487, 36966, 7495];
const MEIKYO = 1233;
const sen = r("sen", "Sen.tsx");
export const samSen = fromLevel(MIN_LEVEL, (i) => {
  const held = new Map<string, number>();
  const findings: Finding[] = [];
  let generated = 0;
  let deaths = 0;
  for (const c of castsOf(i)) {
    // Death loss is already actionable in death advice; report only avoidable Sen overwrites here.
    for (; (i.deaths[deaths] ?? Infinity) <= c.at; deaths++) held.clear();
    if (SPENDERS.includes(c.id)) held.clear();
    const seal = SEN.get(c.id);
    if (!seal || !c.hit || !(c.combo || has(i, MEIKYO, c.at))) continue;
    generated++;
    const before = held.get(seal);
    if (before !== undefined)
      findings.push(
        sen.finding(
          "minor",
          [before, c.at],
          1,
          { wasted: 1, reason: "overwrite" },
          { evidence: [before, c.at] },
        ),
      );
    held.set(seal, c.at);
  }
  return {
    goals: generated ? [sen.goal(generated - findings.length, generated)] : [],
    findings,
  };
});

export const SAM = jobRules(
  "SAM",
  [
    [samBuffs, 70],
    [samSen, 70],
    [tinctureOf("SAM"), 70],
  ],
  "fugetsu fuka sen tincture",
);
