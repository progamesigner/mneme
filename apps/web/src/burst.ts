import { partyBuffs } from "@review/source-act";
import { BURST_NAMES, BURST_ROWS } from "./burst-data";
import { mergeSpans } from "./cooldowns";
import type { EffectUptime, ReportRow } from "./report";

// Medicated (potion) applies to every job and is checked per use: it lasts too long to meet every window.
export const MEDICATED = 49;
// Party buff windows starting this close to the end leave no time to respond; they are not counted.
export const LATE_MS = 10000;

const burstByJob = new Map(
  BURST_ROWS.trim()
    .split("\n")
    .map((line) => {
      const [job = "", ...ids] = line.split(" ");
      return [job, ids.map(Number).filter((id) => id !== MEDICATED)] as const;
    }),
);

// Status id to the action of the same name (0 if none), the duration (0 if unknown) and the English name.
const burstNames = new Map(
  BURST_NAMES.trim()
    .split("\n")
    .map((line) => {
      const [, id = "", action = "", duration = "", name = ""] =
        /^(\d+) (\d+) (\d+) (.*)$/.exec(line) ?? [];
      return [
        Number(id),
        { actionId: Number(action), durationMs: Number(duration), name },
      ] as const;
    }),
);

type Span = readonly [number, number];

export type BurstStatus = Readonly<{
  effectId: number;
  // As logged; the English name from xivanalysis when the player never had it.
  name: string;
  // The action of the same name, to show the name in the page's language; 0 if none.
  actionId: number;
  // Never on the player (e.g. Kunai's Bane, on the enemy): spans are the action's casts plus the status duration.
  fromCasts: boolean;
  uses: number;
  // Party buff windows counted for this status, and those it did not overlap with the party buffs in them.
  windows: number;
  missed: readonly MissedWindow[];
}>;

export type MissedWindow = Readonly<{
  fromMs: number;
  toMs: number;
  names: readonly string[];
}>;

export type PotionUse = Readonly<{
  name: string;
  fromMs: number;
  toMs: number;
  // How much of the potion the player had some party buff.
  coveredMs: number;
  // The party buff span starting closest to fromMs; offsetMs > 0 means it started later.
  nearest: Readonly<{ name: string; offsetMs: number }> | undefined;
}>;

export type BurstCheck = Readonly<{
  statuses: readonly BurstStatus[];
  potions: readonly PotionUse[];
  // Windows left out because the player was dead in them or they started too late.
  skipped: number;
}>;

const overlap = (spans: readonly Span[], from: number, to: number) =>
  spans.reduce(
    (sum, [a, b]) => sum + Math.max(0, Math.min(b, to) - Math.max(a, from)),
    0,
  );

// Burst statuses (xivanalysis buff windows, burst-data.ts) against the party buff windows the player had: unions of
// party buff spans, never counting a buff against its own group (Litany with Litany, either Embolden id).
// Undefined below level 100, where some burst actions are not learned yet.
export function burstCheck(
  row: Pick<ReportRow, "abbreviation" | "effects" | "level" | "skills">,
  durationMs: number,
  dead: readonly Span[],
): BurstCheck | undefined {
  if (row.level !== undefined && row.level < 100) return undefined;
  const party = row.effects.filter((e) => partyBuffs.has(e.effectId));
  const byId = new Map(row.effects.map((e) => [e.effectId, e]));
  let skipped = 0;
  const statuses = (burstByJob.get(row.abbreviation) ?? []).map((id) => {
    const group = partyBuffs.get(id);
    const others = party.filter((e) => partyBuffs.get(e.effectId) !== group);
    const windows = mergeSpans(
      others.flatMap((e) => e.spans),
      [],
    );
    const counted = windows.filter(
      ([from, to]) =>
        from < durationMs - LATE_MS && overlap(dead, from, to) === 0,
    );
    skipped = Math.max(skipped, windows.length - counted.length);
    const info = burstNames.get(id);
    const casts = row.skills.find(
      (s) => !s.pet && info?.actionId && s.actionId === info.actionId,
    );
    const fromCasts =
      !byId.has(id) && casts !== undefined && (info?.durationMs ?? 0) > 0;
    const own: readonly Span[] = fromCasts
      ? mergeSpans(
          (casts?.times ?? []).map(
            (at) =>
              [at, Math.min(at + (info?.durationMs ?? 0), durationMs)] as const,
          ),
          [],
        )
      : (byId.get(id)?.spans ?? []);
    return Object.freeze({
      effectId: id,
      name: byId.get(id)?.name ?? burstNames.get(id)?.name ?? String(id),
      actionId: info?.actionId ?? 0,
      fromCasts,
      uses: own.length,
      windows: counted.length,
      missed: Object.freeze(
        counted
          .filter(([from, to]) => overlap(own, from, to) === 0)
          .map(([fromMs, toMs]) =>
            Object.freeze({
              fromMs,
              toMs,
              names: Object.freeze([
                ...new Set(
                  others
                    .filter((e) => overlap(e.spans, fromMs, toMs) > 0)
                    .map((e) => e.name),
                ),
              ]),
            }),
          ),
      ),
    });
  });
  const starts = party.flatMap((e: EffectUptime) =>
    e.spans.map(([from]) => ({ name: e.name, from })),
  );
  const covering = mergeSpans(
    party.flatMap((e) => e.spans),
    [],
  );
  const potions = (byId.get(MEDICATED)?.spans ?? []).map(([fromMs, toMs]) => {
    const near = starts.reduce<(typeof starts)[number] | undefined>(
      (best, s) =>
        best === undefined ||
        Math.abs(s.from - fromMs) < Math.abs(best.from - fromMs)
          ? s
          : best,
      undefined,
    );
    return Object.freeze({
      name: byId.get(MEDICATED)?.name ?? "",
      fromMs,
      toMs,
      coveredMs: overlap(covering, fromMs, toMs),
      nearest:
        near &&
        Object.freeze({ name: near.name, offsetMs: near.from - fromMs }),
    });
  });
  return Object.freeze({
    statuses: Object.freeze(statuses),
    potions: Object.freeze(potions),
    skipped,
  });
}
