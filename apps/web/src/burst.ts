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

// Per burst status of the player's job: the party buff windows it is checked against (others' groups only), those
// counted (not dead in them, not starting in the last LATE_MS) and the status's own spans.
function statusWindows(
  row: Pick<ReportRow, "abbreviation" | "effects" | "skills">,
  durationMs: number,
  dead: readonly Span[],
) {
  const party = row.effects.filter((e) => partyBuffs.has(e.effectId));
  const byId = new Map(row.effects.map((e) => [e.effectId, e]));
  return (burstByJob.get(row.abbreviation) ?? []).map((id) => {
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
    return {
      id,
      name: byId.get(id)?.name ?? info?.name ?? String(id),
      actionId: info?.actionId ?? 0,
      fromCasts,
      others,
      windows,
      counted,
      own,
    };
  });
}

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
  const statuses = statusWindows(row, durationMs, dead).map((w) => {
    skipped = Math.max(skipped, w.windows.length - w.counted.length);
    return Object.freeze({
      effectId: w.id,
      name: w.name,
      actionId: w.actionId,
      fromCasts: w.fromCasts,
      uses: w.own.length,
      windows: w.counted.length,
      missed: Object.freeze(
        w.counted
          .filter(([from, to]) => overlap(w.own, from, to) === 0)
          .map(([fromMs, toMs]) =>
            Object.freeze({
              fromMs,
              toMs,
              names: Object.freeze([
                ...new Set(
                  w.others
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

// A burst status started this long after its party buff window opened is shown as late (it still counts as met).
export const LATE_START_MS = 5000;
// A missed window names the next use when it comes this soon after the window.
export const NEXT_USE_MS = 30000;

export type BurstCell = Readonly<
  | { kind: "hit"; atMs: number }
  | { kind: "late"; atMs: number; lateMs: number }
  | { kind: "miss"; atMs: number | undefined }
  | { kind: "none" }
>;

// The burst table: one row per party buff window (the counted windows of all statuses, merged where they overlap)
// and per status whether it was up then; the potion column marks a potion overlapping the row.
export function burstRows(
  row: Pick<ReportRow, "abbreviation" | "effects" | "level" | "skills">,
  durationMs: number,
  dead: readonly Span[],
) {
  if (row.level !== undefined && row.level < 100) return undefined;
  const list = statusWindows(row, durationMs, dead);
  const potions =
    row.effects.find((e) => e.effectId === MEDICATED)?.spans ?? [];
  const merged = mergeSpans(
    list.flatMap((w) => w.counted),
    [],
  );
  const cell = (w: (typeof list)[number], from: number, to: number) => {
    const own = w.counted.find(([a, b]) => a < to && b > from);
    if (!own) return Object.freeze({ kind: "none" as const });
    const [wFrom, wTo] = own;
    const used = w.own.find(([a, b]) => a < wTo && b > wFrom);
    if (used === undefined) {
      const next = w.own.find(([a]) => a >= wFrom && a <= wTo + NEXT_USE_MS);
      return Object.freeze({ kind: "miss" as const, atMs: next?.[0] });
    }
    const lateMs = used[0] - wFrom;
    return Object.freeze(
      lateMs > LATE_START_MS
        ? { kind: "late" as const, atMs: used[0], lateMs }
        : { kind: "hit" as const, atMs: used[0] },
    );
  };
  return Object.freeze({
    statuses: Object.freeze(
      list.map((w) =>
        Object.freeze({ effectId: w.id, name: w.name, actionId: w.actionId }),
      ),
    ),
    rows: Object.freeze(
      merged.map(([fromMs, toMs]) => {
        const potion = potions.find(([a, b]) => a < toMs && b > fromMs);
        return Object.freeze({
          fromMs,
          toMs,
          cells: Object.freeze(list.map((w) => cell(w, fromMs, toMs))),
          potion: Object.freeze(
            potion
              ? { kind: "hit" as const, atMs: potion[0] }
              : { kind: "none" as const },
          ),
        });
      }),
    ),
  });
}
