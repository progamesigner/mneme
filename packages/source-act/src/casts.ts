import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem, ActionEffect } from "./events";
import { timestampMs } from "./time";

export type PlayerCast = Readonly<{
  // Credited player id as 8 uppercase hex digits: the caster, or the owner of a pet.
  player: string;
  pet: boolean;
  actionId: number;
  name: string;
  // Stamp and line of the cast's first line (target index 0).
  timeMs: number;
  lineNumber: number;
  // Lines of the cast whose target is not E0000000.
  targets: number;
  // Damage figures on non-player targets, as playerDamage counts them; heal figures on any target.
  damage: number;
  heal: number;
  // A counted line has effect type 1B (combo) with bit 0x100: the combo step landed; starters and broken combos lack it.
  combo: boolean;
}>;
export type CastWindow = Readonly<{
  windowId: number;
  startMs: number;
  endMs: number;
  // In line order.
  casts: readonly PlayerCast[];
}>;

const hex8 = (id: number) => id.toString(16).toUpperCase().padStart(8, "0");
// LogGuide "Object ID": player ids start with byte 10.
const isPlayer = (id: number) => Math.floor(id / 0x1000000) === 0x10;
const NO_TARGET = 0xe0000000;
// The sequence as a number when it is 1-8 hex digits, else -1, which never joins a cast.
// Effect flags of a landed combo step (observed in the 3.0.3.7 logs: a step without it gets no gauge either).
export const isComboFlag = (flags: number) =>
  (flags & 0xff) === 0x1b && (flags & 0x100) !== 0;
export const sequenceOf = (s: string) =>
  /^[0-9A-Fa-f]{1,8}$/.test(s) ? Number.parseInt(s, 16) : -1;

type Open = {
  player: number;
  pet: boolean;
  actionId: number;
  name: string;
  lineNumber: number;
  // Flat [timeMs, targeted (0/1), damage, heal, combo (0/1)] per line.
  lines: number[];
};

// Shared by playerCasts and summarizeLog. A line with target index 0 starts a cast; a later line of the same
// source with index > 0 and the same sequence joins the source's last cast (in the 3.0.3.7 logs every run of a
// source's lines with one sequence starts at index 0). Lines keep their stamps so close can apply the window's
// [startMs, endMs + END_GRACE_MS] range per line, as summarizeWindows does for damage.
export function castTracker() {
  // window id -> casts in line order; source id -> [sequence, cast] of its last cast in the open window.
  const pending = new Map<number, Open[]>();
  const last = new Map<number, [number, Open]>();
  return {
    line(
      windowId: number | undefined,
      source: number,
      caster: number,
      sequence: number,
      targetIndex: number,
      actionId: number,
      name: () => string,
      timeMs: number,
      lineNumber: number,
      target: number,
      damage: number,
      heal: number,
      combo = false,
    ) {
      if (windowId === undefined || caster === 0) return;
      let list = pending.get(windowId);
      if (list === undefined) {
        list = [];
        pending.set(windowId, list);
        last.clear();
      }
      const known = last.get(source);
      let cast: Open;
      if (targetIndex > 0 && sequence >= 0 && known?.[0] === sequence)
        cast = known[1];
      else {
        cast = {
          player: caster,
          pet: caster !== source,
          actionId,
          name: name(),
          lineNumber,
          lines: [],
        };
        list.push(cast);
        last.set(source, [sequence, cast]);
      }
      cast.lines.push(
        timeMs,
        target === NO_TARGET ? 0 : 1,
        damage,
        heal,
        combo ? 1 : 0,
      );
    },
    action(event: ActionEffect, windowId: number | undefined) {
      if (windowId === undefined) return;
      const t = timestampMs(event.timestamp);
      if (t === undefined) return;
      const source = Number.parseInt(event.sourceId, 16);
      const owner =
        event.ownerId === undefined ? 0 : Number.parseInt(event.ownerId, 16);
      const caster = isPlayer(source) ? source : isPlayer(owner) ? owner : 0;
      const target = Number.parseInt(event.targetId, 16);
      let damage = 0;
      let heal = 0;
      let combo = false;
      for (const e of event.effects) {
        if (e.kind === "damage" && !isPlayer(target)) damage += e.damage ?? 0;
        else if (e.kind === "heal") heal += e.amount;
        else if (isComboFlag(Number.parseInt(e.flags, 16))) combo = true;
      }
      this.line(
        windowId,
        source,
        caster,
        sequenceOf(event.sequence),
        event.targetIndex,
        event.actionId,
        () => event.actionName,
        t,
        event.lineNumber,
        target,
        damage,
        heal,
        combo,
      );
    },
    close(encounter: Encounter): CastWindow | undefined {
      const windowId = encounter.start.lineNumber;
      const list = pending.get(windowId) ?? [];
      pending.delete(windowId);
      last.clear();
      const startMs = timestampMs(encounter.start.timestamp);
      const endMs = encounter.end && timestampMs(encounter.end.timestamp);
      if (startMs === undefined || endMs === undefined || endMs <= startMs)
        return undefined;
      const casts: PlayerCast[] = [];
      for (const cast of list) {
        let timeMs: number | undefined;
        let targets = 0;
        let damage = 0;
        let heal = 0;
        let combo = false;
        const { lines } = cast;
        for (let i = 0; i < lines.length; i += 5) {
          const t = lines[i] as number;
          if (t < startMs || t > endMs + END_GRACE_MS) continue;
          timeMs ??= t;
          targets += lines[i + 1] as number;
          damage += lines[i + 2] as number;
          heal += lines[i + 3] as number;
          if (lines[i + 4]) combo = true;
        }
        if (timeMs === undefined) continue;
        casts.push(
          Object.freeze({
            player: hex8(cast.player),
            pet: cast.pet,
            actionId: cast.actionId,
            name: cast.name,
            timeMs,
            lineNumber: cast.lineNumber,
            targets,
            damage,
            heal,
            combo,
          }),
        );
      }
      return Object.freeze({
        windowId,
        startMs,
        endMs,
        casts: Object.freeze(casts),
      });
    },
  };
}

// Per closed window: every 21/22 cast by a player or a pet with a player owner (credited to the owner), on any
// target. A line counts for the window open at it when stamped in [startMs, endMs + END_GRACE_MS]; a cast whose
// lines all fall outside is left out, and its time is its first counted line's. Windows that are unterminated or
// whose end is not after their start are skipped. Rules: docs/architecture.md.
export function* playerCasts(
  items: Iterable<ActEventItem>,
): Generator<CastWindow, void, undefined> {
  const tracker = castTracker();
  for (const item of scanEncounters(items, (e) => e.type === "action-effect")) {
    if (item.type === "pass") {
      if (item.event.type === "action-effect")
        tracker.action(item.event, item.window?.lineNumber);
    } else if (item.type === "encounter") {
      const window = tracker.close(item.encounter);
      if (window) yield window;
    }
  }
}
