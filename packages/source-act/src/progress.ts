import { END_GRACE_MS } from "@review/combat";
import { type Encounter, scanEncounters } from "./encounters";
import type { ActEventItem, ActionEffect } from "./events";
import { timestampMs } from "./time";

export type BossProgress = Readonly<{
  windowId: number;
  // The main target: of the enemies hit, the one with the largest max HP on its last line.
  targetId: string;
  // Its name on its first line in the window.
  name: string;
  // HP and max HP on its last line, logged before that line's effect.
  hp: number;
  maxHp: number;
  lineNumber: number;
  // HP per second from the window start, as the last HP logged in that second, carried forward; maxHp before the
  // first. Lines stamped in [start, end + END_GRACE_MS] count, later grace lines in the last second, as the damage
  // series does. Undefined for a window without a valid end.
  curve: readonly number[] | undefined;
  // Every enemy hit with a known HP in the window, as 8 uppercase hex digits, sorted.
  enemies: readonly string[];
}>;

// LogGuide "Object ID": players start with byte 10, NPCs and enemies with 40.
const prefix = (id: number) => Math.floor(id / 0x1000000);
const hex8 = (id: number) => id.toString(16).toUpperCase().padStart(8, "0");

type Seen = {
  id: number;
  name: string;
  hp: number;
  maxHp: number;
  lineNumber: number;
  // Flat [timeMs, hp] pairs in line order.
  samples: number[];
};

// Shared by bossProgress and summarizeLog. Per open window, the last HP of every enemy (40 prefix) that a
// player (10 prefix) or a pet with a player owner hit on a 21/22 line with known HP and nonzero max HP.
export function progressTracker() {
  let window = 0;
  // Insertion order is first-seen order, which breaks ties.
  let seen = new Map<number, Seen>();
  return {
    // name is read only for a target's first line in the window.
    hit(
      windowId: number | undefined,
      caster: number,
      target: number,
      hp: number | undefined,
      maxHp: number | undefined,
      lineNumber: number,
      timeMs: number | undefined,
      name: () => string,
    ) {
      if (windowId === undefined || prefix(caster) !== 0x10) return;
      if (prefix(target) !== 0x40) return;
      if (hp === undefined || maxHp === undefined || maxHp === 0) return;
      if (windowId !== window) {
        window = windowId;
        seen = new Map();
      }
      let known = seen.get(target);
      if (known === undefined) {
        known = {
          id: target,
          name: name(),
          hp,
          maxHp,
          lineNumber,
          samples: [],
        };
        seen.set(target, known);
      } else {
        known.hp = hp;
        known.maxHp = maxHp;
        known.lineNumber = lineNumber;
      }
      if (timeMs !== undefined) known.samples.push(timeMs, hp);
    },
    action(event: ActionEffect, windowId: number | undefined) {
      const source = Number.parseInt(event.sourceId, 16);
      const owner =
        event.ownerId === undefined ? 0 : Number.parseInt(event.ownerId, 16);
      const caster =
        prefix(source) === 0x10 ? source : prefix(owner) === 0x10 ? owner : 0;
      this.hit(
        windowId,
        caster,
        Number.parseInt(event.targetId, 16),
        event.targetHp,
        event.targetMaxHp,
        event.lineNumber,
        timestampMs(event.timestamp),
        () => event.targetName,
      );
    },
    close(encounter: Encounter): BossProgress | undefined {
      const windowId = encounter.start.lineNumber;
      if (windowId !== window) return undefined;
      let best: Seen | undefined;
      for (const s of seen.values())
        if (!best || s.maxHp > best.maxHp) best = s;
      const enemies = Object.freeze([...seen.keys()].map(hex8).sort());
      window = 0;
      seen = new Map();
      if (best === undefined) return undefined;
      return Object.freeze({
        curve: curveOf(best, encounter),
        windowId,
        targetId: hex8(best.id),
        name: best.name,
        hp: best.hp,
        maxHp: best.maxHp,
        lineNumber: best.lineNumber,
        enemies,
      });
    },
  };
}

// The last sample in each second wins because samples are in line order.
function curveOf(seen: Seen, encounter: Encounter) {
  const startMs = timestampMs(encounter.start.timestamp);
  const endMs = encounter.end && timestampMs(encounter.end.timestamp);
  if (startMs === undefined || endMs === undefined || endMs <= startMs)
    return undefined;
  const count = Math.max(1, Math.ceil((endMs - startMs) / 1000));
  const last = new Array<number | undefined>(count).fill(undefined);
  const { samples } = seen;
  for (let i = 0; i < samples.length; i += 2) {
    const t = samples[i] as number;
    if (t < startMs || t > endMs + END_GRACE_MS) continue;
    last[Math.min(count - 1, Math.floor((t - startMs) / 1000))] =
      samples[i + 1];
  }
  let hp = seen.maxHp;
  return Object.freeze(
    last.map((v) => {
      if (v !== undefined) hp = v;
      return hp;
    }),
  );
}

// Per closed window with a hit enemy: its main target and that target's last logged HP. Rules: docs/architecture.md.
export function* bossProgress(
  items: Iterable<ActEventItem>,
): Generator<BossProgress, void, undefined> {
  const tracker = progressTracker();
  for (const item of scanEncounters(items, (e) => e.type === "action-effect")) {
    if (item.type === "pass") {
      if (item.event.type === "action-effect")
        tracker.action(item.event, item.window?.lineNumber);
    } else if (item.type === "encounter") {
      const progress = tracker.close(item.encounter);
      if (progress) yield progress;
    }
  }
}
