import { hex8, isPlayer, NO_TARGET } from "./actors";
import { type ClosedRange, inWindow, type Tracker } from "./windowed";

export { sequenceOf } from "./readings";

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
  // Distinct non-player targets of those lines, as 8 uppercase hex digits, in first-hit order.
  enemies: readonly string[];
  // Damage figures on non-player targets, as playerDamage counts them; heal figures on any target.
  damage: number;
  heal: number;
  // A counted line landed a combo step; starters and broken combos lack it.
  combo: boolean;
  // First normal damage effect on a non-player target; zero is a known lack of bonus.
  bonusPercent?: number;
  // The caster's MP on the cast's first line (field 34); undefined for a pet's cast or an unreadable field.
  mp: number | undefined;
}>;
// In line order.
export type CastWindow = ClosedRange &
  Readonly<{ casts: readonly PlayerCast[] }>;

type Part = Readonly<{
  timeMs: number;
  target: number;
  damage: number;
  heal: number;
  combo: boolean;
  bonusPercent: number | undefined;
}>;
type Open = Pick<
  PlayerCast,
  "player" | "pet" | "actionId" | "name" | "lineNumber" | "mp"
> &
  Readonly<{ sequence: number; parts: Part[] }>;

// A line with target index 0 starts a cast; a later line of the same source with index > 0 and the same sequence joins
// the source's last cast (in the 3.0.3.7 logs every run of a source's lines with one sequence starts at index 0).
// Lines keep their stamps so close can apply the window's range per line, as summarizeWindows does for damage.
export function castTracker(): Tracker<CastWindow> {
  let casts: Open[] = [];
  // Source id to its last cast in the open window.
  const last = new Map<number, Open>();
  return {
    hit(hit, open) {
      const { source, caster, sequence, target } = hit;
      if (!open || caster === 0) return;
      let cast = last.get(source);
      if (
        hit.targetIndex === 0 ||
        sequence < 0 ||
        cast?.sequence !== sequence
      ) {
        const pet = caster !== source;
        cast = {
          player: hex8(caster),
          pet,
          actionId: hit.actionId,
          name: hit.actionName(),
          lineNumber: hit.lineNumber,
          mp: pet ? undefined : hit.mp,
          sequence,
          parts: [],
        };
        casts.push(cast);
        last.set(source, cast);
      }
      const friendly = isPlayer(target);
      cast.parts.push({
        timeMs: hit.timeMs,
        target,
        damage: friendly ? 0 : hit.damage,
        heal: hit.heal,
        combo: hit.combo,
        bonusPercent: friendly ? undefined : hit.bonusPercent,
      });
    },
    close(range) {
      const all = casts;
      casts = [];
      last.clear();
      if (range === undefined) return undefined;
      const kept: PlayerCast[] = [];
      for (const cast of all) {
        let first: Part | undefined;
        let bonusPercent: number | undefined;
        let targets = 0;
        let damage = 0;
        let heal = 0;
        let combo = false;
        const enemies: string[] = [];
        for (const part of cast.parts) {
          if (!inWindow(part.timeMs, range)) continue;
          first ??= part;
          bonusPercent ??= part.bonusPercent;
          damage += part.damage;
          heal += part.heal;
          combo ||= part.combo;
          if (part.target === NO_TARGET) continue;
          targets++;
          const id = hex8(part.target);
          if (!isPlayer(part.target) && !enemies.includes(id)) enemies.push(id);
        }
        if (first === undefined) continue;
        kept.push({
          player: cast.player,
          pet: cast.pet,
          actionId: cast.actionId,
          name: cast.name,
          timeMs: first.timeMs,
          lineNumber: cast.lineNumber,
          targets,
          enemies,
          damage,
          heal,
          combo,
          mp: cast.mp,
          ...(bonusPercent !== undefined && { bonusPercent }),
        });
      }
      return { ...range, casts: kept };
    },
  };
}
