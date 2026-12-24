import { isNpc, normalizeId, parseId } from "./actors";
import type { AddCombatant, Death, Targetable } from "./events";
import { type ClosedRange, type Tracker, windowList } from "./windowed";

export type TargetToggle = Readonly<{
  // 8 uppercase hex digits; only targets with the 40 prefix are kept.
  targetId: string;
  targetName: string;
  targetable: boolean;
  timeMs: number;
  lineNumber: number;
}>;
// A 40-prefix enemy's 03 (appears), 25 (dies) or 04 (removed) line.
export type EnemyEvent = Readonly<{
  targetId: string;
  targetName: string;
  kind: "add" | "death" | "remove";
  timeMs: number;
  lineNumber: number;
}>;
// Both in line order.
export type TargetableWindow = ClosedRange &
  Readonly<{
    toggles: readonly TargetToggle[];
    lifecycle: readonly EnemyEvent[];
  }>;

const LIFECYCLE = {
  "add-combatant": "add",
  death: "death",
  "remove-combatant": "remove",
} as const;

// 34 lines on enemies and their 03, 25 and 04 lines per window. Player pets (an 03 or 04 with an owner, seen in or out
// of a window) are left out from then on.
export function targetableTracker() {
  const toggles = windowList<TargetToggle>();
  const lifecycle = windowList<EnemyEvent>();
  const pets = new Set<string>();
  const isEnemy = (id: string) => isNpc(parseId(id)) && !pets.has(id);
  return {
    toggle(event: Targetable, timeMs: number, open: boolean) {
      const { targetName, targetable, lineNumber } = event;
      const targetId = normalizeId(event.targetId);
      if (open && isEnemy(targetId))
        toggles.push({ targetId, targetName, targetable, timeMs, lineNumber });
    },
    enemy(event: AddCombatant | Death, timeMs: number, open: boolean) {
      const { type, lineNumber } = event;
      const [id, targetName] =
        type === "death"
          ? [event.targetId, event.targetName]
          : [event.id, event.name];
      const targetId = normalizeId(id);
      if (type !== "death" && event.ownerId !== undefined) pets.add(targetId);
      if (open && isEnemy(targetId))
        lifecycle.push({
          targetId,
          targetName,
          kind: LIFECYCLE[type],
          timeMs,
          lineNumber,
        });
    },
    close(range): TargetableWindow | undefined {
      const shown = toggles.take(range);
      const lives = lifecycle.take(range);
      return (
        range && { ...range, toggles: shown ?? [], lifecycle: lives ?? [] }
      );
    },
  } satisfies Tracker<TargetableWindow> & Record<string, unknown>;
}

export type DowntimeSpan = Readonly<{
  fromMs: number;
  toMs: number;
  // proven: no enemy that anyone could target was left; otherwise open names the never-hit enemies that were
  // targetable at some point in the span (they may be invulnerable adds or ones the party ignored).
  proven: boolean;
  open: readonly string[];
}>;

// Spans of [startMs, endMs] in which none of the enemies players hit could be hit. Such an enemy is available unless it
// has not appeared yet (its first lifecycle line in the window is an 03), died (25), was removed (04, unless the same id
// appears again later) or its last 34 hid it; if its first 34 in the window shows it, it was hidden before.
// Lines in the same ms apply together. Never-hit enemies that were ever shown by a 34 only decide proven/open.
export function downtimeSpans(
  toggles: readonly TargetToggle[],
  lifecycle: readonly EnemyEvent[],
  enemies: readonly string[],
  startMs: number,
  endMs: number,
): readonly DowntimeSpan[] {
  if (enemies.length === 0) return [];
  const hit = new Set(enemies);
  type State = {
    name: string;
    watched: boolean;
    present: boolean;
    alive: boolean;
    targetable: boolean;
  };
  const states = new Map<string, State>();
  const shown = toggles.filter((t) => t.targetable).map((t) => t.targetId);
  for (const id of [...hit, ...shown])
    states.set(id, {
      name: id,
      watched: !hit.has(id),
      present: lifecycle.find((e) => e.targetId === id)?.kind !== "add",
      alive: true,
      targetable: !toggles.find((t) => t.targetId === id)?.targetable,
    });
  // A removal the same id comes back from (a mass despawn and re-add) did not end the enemy.
  const ended = (e: EnemyEvent, i: number) =>
    e.kind !== "remove" ||
    !lifecycle.some(
      (l, j) => j > i && l.targetId === e.targetId && l.kind === "add",
    );
  const steps = [
    ...toggles.map((t) => ({ ...t, change: { targetable: t.targetable } })),
    ...lifecycle.filter(ended).map((e) => ({
      ...e,
      change:
        e.kind === "add"
          ? { present: true, alive: true }
          : e.kind === "death"
            ? { alive: false }
            : { present: false },
    })),
  ]
    .map((s) => ({ ...s, at: Math.min(Math.max(s.timeMs, startMs), endMs) }))
    .sort((a, b) => a.at - b.at || a.lineNumber - b.lineNumber);
  // The names of a span's open enemies are the last ones logged.
  for (const { targetId, targetName } of [...toggles, ...lifecycle]) {
    const state = states.get(targetId);
    if (state && targetName) state.name = targetName;
  }
  const spans: DowntimeSpan[] = [];
  let since: number | undefined;
  let open = new Set<State>();
  // Looks at the enemies after everything stamped at one time.
  const look = (at: number) => {
    const available = [...states.values()].filter(
      (s) => s.present && s.alive && s.targetable,
    );
    if (available.every((s) => s.watched)) {
      if (since === undefined) open = new Set();
      since ??= at;
      for (const s of available) open.add(s);
    } else end(at);
  };
  const end = (at: number) => {
    if (since !== undefined && at > since)
      spans.push({
        fromMs: since,
        toMs: at,
        proven: open.size === 0,
        open: [...open].map((s) => s.name),
      });
    since = undefined;
  };
  look(startMs);
  steps.forEach(({ at, targetId, change }, i) => {
    const state = states.get(targetId);
    if (state) Object.assign(state, change);
    if (at !== steps[i + 1]?.at) look(at);
  });
  end(endMs);
  return spans;
}
