import { MIN_LEVEL } from "../level";
import { ownCasts } from "../rotation/windows";
import type {
  Finding,
  Goal,
  JobInput,
  JobModule,
  JobResult,
  JobRules,
  Span,
} from "./finding";

const eligible = (i: JobInput) =>
  (i.row.level ?? 0) >= MIN_LEVEL && i.activeMs > 0;
const activeAt = (i: JobInput, at: number) =>
  i.active.some(([a, b]) => a <= at && at < b);
const activeLength = (i: JobInput, a: number, b: number) =>
  i.active.reduce(
    (s, [x, y]) => s + Math.max(0, Math.min(y, b) - Math.max(x, a)),
    0,
  );
const has = (i: JobInput, status: number, at: number) =>
  i.row.effects.some(
    (e) =>
      e.effectId === status && e.spans.some(([a, b]) => a <= at && at <= b),
  );
const goal = (
  key: string,
  actual: number,
  target: number,
  source: string,
  higherIsBetter = true,
): Goal => ({
  job: "AST",
  key: `job.AST.${key}`,
  actual,
  target,
  unit: "count",
  higherIsBetter,
  confidence: "estimated",
  source,
});

// Healing intent is absent; available support does not prove the heal was unnecessary.
function supportHeals(input: JobInput, kind: "helios" | "synastry"): JobResult {
  if (!eligible(input)) return { goals: [], findings: [] };
  const casts = ownCasts(input.row.skills);
  const bad: number[] = [];
  const heals = kind === "helios" ? [3600, 3601, 37030] : [3594, 3610];
  const ready = (id: number, at: number, cd: number) =>
    !casts.some((c) => c.actionId === id && c.at <= at && at < c.at + cd);
  for (const c of casts) {
    if (!heals.includes(c.actionId) || !activeAt(input, c.at)) continue;
    if (kind === "synastry") {
      if (!has(input, 845, c.at) && ready(3612, c.at, 120000)) bad.push(c.at);
    } else {
      const horoscope = has(input, 1890, c.at) || !ready(16557, c.at, 60000);
      const neutral =
        c.actionId !== 3600 &&
        (has(input, 1892, c.at) || !ready(16559, c.at, 120000));
      if (!horoscope && !neutral) bad.push(c.at);
    }
  }
  const source = `ast/modules/${kind === "helios" ? "Helios" : "Synastry"}.tsx`;
  return {
    goals: [goal(kind, bad.length, 0, source, false)],
    findings: bad.length
      ? [
          {
            job: "AST",
            key: `job.AST.${kind}`,
            severity:
              bad.length >= (kind === "helios" ? 5 : 10) ? "medium" : "minor",
            confidence: "estimated",
            fromMs: bad[0] ?? 0,
            toMs: bad.at(-1) ?? 0,
            evidence: bad,
            impact: bad.length,
            params: { count: bad.length },
            source,
          },
        ]
      : [],
  };
}

export const helios: JobModule = (i) => supportHeals(i, "helios");
export const synastry: JobModule = (i) => supportHeals(i, "synastry");

// Cooldowns run in wall time; only held time while the player could act creates an opportunity.
function opportunities(
  i: JobInput,
  actionId: number,
  recast: number,
  opener = 0,
) {
  const uses = ownCasts(i.row.skills).filter(
    (c) => c.actionId === actionId && 0 <= c.at && c.at < i.durationMs,
  );
  let ready = 0;
  const held: Span[] = [];
  for (const at of [...uses.map((c) => c.at), i.durationMs]) {
    const start = ready === 0 && at <= opener ? at : ready;
    for (const [a, b] of i.active) {
      const x = Math.max(a, start),
        y = Math.min(b, at);
      if (x < y) held.push([x, y]);
    }
    ready = at + recast;
  }
  return { uses, held, heldMs: held.reduce((s, [a, b]) => s + b - a, 0) };
}

export const earthlyStar: JobModule = (input) => {
  if (!eligible(input)) return { goals: [], findings: [] };
  const source = "ast/modules/EarthlyStar.tsx";
  const { uses, held, heldMs } = opportunities(input, 7439, 60000, 7500);
  const early = ownCasts(input.row.skills, [7440]).filter(
    (c) => c.actionId === 7440 && activeAt(input, c.at),
  );
  const missed = Math.floor(heldMs / 60000);
  const findings: Finding[] = [];
  if (early.length)
    findings.push({
      job: "AST",
      key: "job.AST.earlyStar",
      severity: early.length >= 2 ? "major" : "medium",
      confidence: "verified",
      fromMs: early[0]?.at ?? 0,
      toMs: early.at(-1)?.at ?? 0,
      evidence: early.map((c) => c.at),
      impact: early.length,
      params: { count: early.length },
      source,
    });
  const worst = [...held].sort(
    (a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0],
  )[0];
  if (missed && worst)
    findings.push({
      job: "AST",
      key: "job.AST.starUses",
      severity: missed >= 2 ? "major" : "medium",
      confidence: "estimated",
      fromMs: worst[0],
      toMs: worst[1],
      evidence: uses.map((c) => c.at),
      impact: missed,
      params: { missed, heldMs },
      source,
    });
  return {
    goals: [
      goal("earlyStar", early.length, 0, source, false),
      goal("starUses", uses.length, uses.length + missed, source),
    ],
    findings,
  };
};

export const macrocosmos: JobModule = (input) => {
  if (!eligible(input)) return { goals: [], findings: [] };
  const source = "ast/modules/Macrocosmos.tsx";
  const { uses, held, heldMs } = opportunities(input, 25874, 180000);
  // A final fragment shorter than a GCD cannot establish another opportunity.
  const missed = Math.floor((heldMs + 180000 - input.gcdMs) / 180000);
  const target = uses.length + missed;
  const lost = target ? missed / target : 0;
  const worst = [...held].sort(
    (a, b) => b[1] - b[0] - (a[1] - a[0]) || a[0] - b[0],
  )[0];
  return {
    goals: [goal("macrocosmos", uses.length, target, source)],
    findings:
      lost >= 0.5 && worst
        ? [
            {
              job: "AST",
              key: "job.AST.macrocosmos",
              severity:
                lost >= 0.9 ? "major" : lost >= 0.75 ? "medium" : "minor",
              confidence: "estimated",
              fromMs: worst[0],
              toMs: worst[1],
              evidence: uses.map((c) => c.at),
              impact: missed,
              params: { uses: uses.length, possible: target },
              source,
            },
          ]
        : [],
  };
};

export const droppedDefensives: JobModule = (input) => {
  if (!eligible(input)) return { goals: [], findings: [] };
  const source = "ast/modules/DroppedDefensives.tsx";
  const casts = ownCasts(input.row.skills);
  const open = new Map<number, number>();
  const findings: Finding[] = [];
  const dropped = (actionId: number, fromMs: number, toMs: number) => {
    if (
      toMs >= input.durationMs ||
      activeLength(input, fromMs, toMs) < input.gcdMs ||
      !activeAt(input, toMs)
    )
      return;
    if (input.deaths.some((d) => fromMs <= d && d <= toMs + 2500)) return;
    findings.push({
      job: "AST",
      key: "job.AST.droppedDefensive",
      severity: "minor",
      confidence: "verified",
      fromMs,
      toMs,
      evidence: [fromMs, toMs],
      impact: 1,
      params: { actionId },
      source,
    });
  };
  // Unlike xivanalysis, do not invent prepull Arrow/Spire cards or advise on unfinished windows.
  for (const c of casts) {
    if (c.actionId === 37017 || c.actionId === 37018) {
      for (const [id, at] of open) {
        dropped(id, at, c.at);
      }
      open.clear();
      for (const id of c.actionId === 37017
        ? [37024, 37025]
        : [37027, 37028, 7445])
        open.set(id, c.at);
    } else if (open.has(c.actionId)) {
      open.delete(c.actionId);
    }
  }
  for (const [a, b] of input.row.effects
    .filter((e) => e.effectId === 3895)
    .flatMap((e) => e.spans)) {
    const used = casts.some(
      (c) => c.actionId === 37031 && a <= c.at && c.at <= b,
    );
    if (!used && b - a >= 30000 && b < input.durationMs) {
      dropped(37031, a, b);
    }
  }
  return {
    goals: [goal("droppedDefensive", findings.length, 0, source, false)],
    findings,
  };
};

export const AST: JobRules = {
  modules: [earthlyStar, helios, synastry, macrocosmos, droppedDefensives],
  verified: [],
  synced: [
    [earthlyStar, 70],
    [macrocosmos, 90],
    [droppedDefensives, 70],
  ],
};
