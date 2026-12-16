import type { Encounter } from "./encounters";
import type { AddCombatant, Death, Targetable } from "./events";
import { timestampMs } from "./time";
import { windowLists } from "./windowed";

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
export type TargetableWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  toggles: readonly TargetToggle[];
  lifecycle: readonly EnemyEvent[];
}>;

const normalize = (id: string) => id.toUpperCase().padStart(8, "0");

// For summarizeLog: 34 lines on a 40-prefix target and 03/25/04 lines on 40-prefix ids per window, kept when
// stamped in [startMs, endMs + END_GRACE_MS]. Player pets (an 03 or 04 with an owner, seen in or out of a window)
// are left out from then on.
export function targetableTracker() {
  const lists = windowLists<TargetToggle>();
  const enemies = windowLists<EnemyEvent>();
  const pets = new Set<string>();
  return {
    toggle(event: Targetable, windowId: number | undefined) {
      if (windowId === undefined) return;
      const targetId = normalize(event.targetId);
      if (!targetId.startsWith("40") || pets.has(targetId)) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      lists.push(
        windowId,
        Object.freeze({
          targetId,
          targetName: event.targetName,
          targetable: event.targetable,
          timeMs,
          lineNumber: event.lineNumber,
        }),
      );
    },
    enemy(event: AddCombatant | Death, windowId: number | undefined) {
      const death = event.type === "death";
      const targetId = normalize(death ? event.targetId : event.id);
      if (!targetId.startsWith("40")) return;
      if (!death && event.ownerId !== undefined) pets.add(targetId);
      if (windowId === undefined || pets.has(targetId)) return;
      const timeMs = timestampMs(event.timestamp);
      if (timeMs === undefined) return;
      enemies.push(
        windowId,
        Object.freeze({
          targetId,
          targetName: death ? event.targetName : event.name,
          kind: death
            ? "death"
            : event.type === "add-combatant"
              ? "add"
              : "remove",
          timeMs,
          lineNumber: event.lineNumber,
        }),
      );
    },
    close(encounter: Encounter): TargetableWindow | undefined {
      const w = lists.take(encounter);
      const e = enemies.take(encounter);
      if (w === undefined) return undefined;
      const { windowId, startMs, endMs, items } = w;
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        toggles: Object.freeze(items),
        lifecycle: Object.freeze(e?.items ?? []),
      });
    },
  };
}

export type DowntimeSpan = Readonly<{
  fromMs: number;
  toMs: number;
  // proven: no enemy that anyone could target was left; otherwise open names the never-hit enemies that were
  // targetable at some point in the span (they may be invulnerable adds or ones the party ignored).
  proven: boolean;
  open: readonly string[];
}>;

type EnemyState = { present: boolean; alive: boolean; targetable: boolean };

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
  if (enemies.length === 0) return Object.freeze([]);
  const hit = new Set(enemies);
  const watched = new Set(
    toggles
      .filter((t) => t.targetable && !hit.has(t.targetId))
      .map((t) => t.targetId),
  );
  const names = new Map<string, string>();
  const state = new Map<string, EnemyState>();
  for (const id of [...hit, ...watched]) {
    const first = lifecycle.find((e) => e.targetId === id);
    state.set(id, {
      present: first?.kind !== "add",
      alive: true,
      targetable: !(
        toggles.find((t) => t.targetId === id)?.targetable ?? false
      ),
    });
  }
  type Step = Readonly<{ at: number; line: number; apply: () => void }>;
  const steps: Step[] = [];
  const clamp = (t: number) => Math.min(Math.max(t, startMs), endMs);
  for (const t of toggles) {
    const s = state.get(t.targetId);
    if (s === undefined) continue;
    if (t.targetName) names.set(t.targetId, t.targetName);
    steps.push({
      at: clamp(t.timeMs),
      line: t.lineNumber,
      apply: () => {
        s.targetable = t.targetable;
      },
    });
  }
  lifecycle.forEach((e, i) => {
    const s = state.get(e.targetId);
    if (s === undefined) return;
    if (e.targetName) names.set(e.targetId, e.targetName);
    // A removal the same id comes back from (a mass despawn and re-add) did not end the enemy.
    if (
      e.kind === "remove" &&
      lifecycle.some(
        (l, j) => j > i && l.targetId === e.targetId && l.kind === "add",
      )
    )
      return;
    steps.push({
      at: clamp(e.timeMs),
      line: e.lineNumber,
      apply: () => {
        if (e.kind === "add") {
          s.present = true;
          s.alive = true;
        } else if (e.kind === "death") s.alive = false;
        else s.present = false;
      },
    });
  });
  steps.sort((a, b) => a.at - b.at || a.line - b.line);
  const available = (id: string) => {
    const s = state.get(id);
    return s?.present === true && s.alive && s.targetable;
  };
  const down = () => ![...hit].some(available);
  const spans: DowntimeSpan[] = [];
  let since: number | undefined;
  let open = new Set<string>();
  const look = () => {
    for (const id of watched) if (available(id)) open.add(id);
  };
  const close = (at: number) => {
    if (since !== undefined && at > since) {
      const shown = [...open].map((id) => names.get(id) ?? id);
      spans.push(
        Object.freeze({
          fromMs: since,
          toMs: at,
          proven: shown.length === 0,
          open: Object.freeze(shown),
        }),
      );
    }
    since = undefined;
  };
  if (down()) {
    since = startMs;
    look();
  }
  for (let i = 0; i < steps.length; ) {
    const at = steps[i]?.at as number;
    for (; i < steps.length && steps[i]?.at === at; i++) steps[i]?.apply();
    if (down()) {
      if (since === undefined) {
        since = at;
        open = new Set();
      }
      look();
    } else close(at);
  }
  if (since !== undefined) close(endMs);
  return Object.freeze(spans);
}
