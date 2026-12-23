import type { Patch } from "../patch";
import type { EffectUptime, OwnStatus, ReportRow, SkillRow } from "../report";
import { activeSpans, type JobInput, type Span } from "./finding";

// A JobInput for module tests: only the fields a module reads are real; the window is a stub.
export function jobInputOf(
  o: Readonly<{
    job: string;
    durationMs?: number;
    effects?: readonly EffectUptime[];
    skills?: readonly SkillRow[];
    statusEvents?: readonly OwnStatus[];
    deaths?: readonly number[];
    dead?: readonly Span[];
    downtime?: readonly Span[];
    gcdMs?: number;
    level?: number;
    patch?: Patch;
  }>,
): JobInput {
  const durationMs = o.durationMs ?? 120000;
  const dead = o.dead ?? [];
  const downtime = o.downtime ?? [];
  const active = activeSpans(durationMs, dead, downtime);
  const row = {
    player: 1,
    abbreviation: o.job,
    level: o.level ?? 100,
    effects: o.effects ?? [],
    skills: o.skills ?? [],
    statusEvents: o.statusEvents ?? [],
  } as unknown as ReportRow;
  return {
    row,
    window: {
      durationMs,
      downtime,
      deaths: [],
      revives: [],
      ...(o.patch && { patch: o.patch }),
    } as never,
    durationMs,
    deaths: o.deaths ?? [],
    dead,
    downtime,
    active,
    activeMs: active.reduce((s, [a, b]) => s + b - a, 0),
    gcdMs: o.gcdMs ?? 2500,
  };
}
