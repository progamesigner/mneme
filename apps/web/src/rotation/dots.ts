import type { OwnStatus } from "../report";
import { DOT_ROWS } from "./dot-data";

type Dot = Readonly<{ statusId: number; durationMs: number; actionId: number }>;
type DotRule = Readonly<{
  target: number;
  dots: readonly Dot[];
  // Each requirement sums its statuses' uptime; the rule is the mean of the requirements.
  requirements: readonly (readonly number[])[];
}>;

const parse = (text: string): ReadonlyMap<string, DotRule> =>
  new Map(
    text
      .trim()
      .split("\n")
      .map((line): [string, DotRule] => {
        const [job = "", target, dots = "", requirements = ""] =
          line.split(" ");
        return [
          job,
          {
            target: Number(target),
            dots: dots.split(",").map((d) => {
              const [statusId, durationMs, actionId] = d.split(":").map(Number);
              return {
                statusId: statusId ?? 0,
                durationMs: durationMs ?? 0,
                actionId: actionId ?? 0,
              };
            }),
            requirements: requirements
              .split(";")
              .map((r) => r.split("+").map(Number)),
          },
        ];
      }),
  );
export const DOTS = parse(DOT_ROWS);
// The DoTs a level below the first number has instead, in DOT_ROWS' format (durations: 7.3 tooltips); lowest first.
const BELOW: readonly (readonly [number, ReadonlyMap<string, DotRule>])[] = [
  [
    72,
    parse(`
AST 95 843:30000:3608 843
SCH 95 189:30000:17865 189
SGE 95 2614:30000:24293 2614
WHM 95 144:30000:132 144
`),
  ],
  [82, parse("SGE 95 2615:30000:24308 2615")],
  [86, parse("DRG 90 118:24000:88 118")],
  [92, parse("BLM 95 163:27000:153,1210:21000:7420 163+1210")],
];
const dotsOf = (job: string, level: number) =>
  BELOW.find(([below, dots]) => level < below && dots.has(job))?.[1].get(job) ??
  DOTS.get(job);

export type DotRow = Readonly<{
  statusId: number;
  actionId: number;
  // Mean over the enemies it was applied to of uptime / pull length, in percent.
  uptime: number;
  // Time refreshed before it ran out (data duration minus the time since the last apply), ms per minute of pull.
  clipPerMinute: number;
  applications: number;
  targets: number;
}>;
export type DotCheck = Readonly<{
  target: number;
  // The checklist rule: mean of the requirements, each a sum of its statuses' uptime.
  percent: number;
  rows: readonly DotRow[];
}>;

// After xivanalysis core DoTs and Statuses.getUptime, on the player's own 26/30 lines on enemies (40 ids):
// an apply opens, a remove closes; an apply still open at the end runs to its last refresh plus the data duration.
// Time is cut to the pull; untargetable time is not left out (xivanalysis leaves out only invulnerability).
export function dotCheck(
  job: string,
  statuses: readonly OwnStatus[],
  durationMs: number,
  level = 100,
): DotCheck | undefined {
  const rule = dotsOf(job, level);
  if (rule === undefined || durationMs <= 0) return undefined;
  const rows = rule.dots.map((dot): DotRow => {
    const byTarget = new Map<string, OwnStatus[]>();
    for (const s of statuses)
      if (s.effectId === dot.statusId && !s.self && s.targetId.startsWith("40"))
        byTarget.set(s.targetId, [...(byTarget.get(s.targetId) ?? []), s]);
    let clip = 0;
    let uptimes = 0;
    let applications = 0;
    let targets = 0;
    for (const events of byTarget.values()) {
      const adds = events.filter((e) => e.kind === "add");
      if (adds.length === 0) continue;
      targets++;
      applications += adds.length;
      let clipped = 0;
      for (let i = 1; i < adds.length; i++)
        clipped += Math.max(
          0,
          dot.durationMs - ((adds[i]?.at ?? 0) - (adds[i - 1]?.at ?? 0)),
        );
      clip += Math.round(clipped / (durationMs / 60000));
      let uptime = 0;
      let apply: number | undefined;
      let refresh = 0;
      const span = (from: number, to: number) => {
        uptime += Math.max(0, Math.min(to, durationMs) - from);
      };
      for (const e of events) {
        if (e.kind === "add") {
          apply ??= e.at;
          refresh = e.at;
        } else if (apply !== undefined) {
          span(apply, e.at);
          apply = undefined;
        }
      }
      if (apply !== undefined) span(apply, refresh + dot.durationMs);
      uptimes += uptime / durationMs;
    }
    return {
      statusId: dot.statusId,
      actionId: dot.actionId,
      uptime: targets === 0 ? 0 : (uptimes / targets) * 100,
      clipPerMinute: clip,
      applications,
      targets,
    };
  });
  const uptimeOf = (id: number) =>
    rows.find((r) => r.statusId === id)?.uptime ?? 0;
  const percent =
    rule.requirements.reduce(
      (sum, ids) => sum + ids.reduce((n, id) => n + uptimeOf(id), 0),
      0,
    ) / rule.requirements.length;
  return { target: rule.target, percent, rows };
}
