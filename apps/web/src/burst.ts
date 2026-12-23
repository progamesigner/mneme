import { actionInfo, partyBuffs } from "@review/source-act";
import { BURST_NAMES, BURST_ROWS } from "./burst-data";
import { mergeSpans } from "./cooldowns";
import { learned, MIN_LEVEL } from "./level";
import { type Patch, since } from "./patch";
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
  `${BURST_NAMES.trim()}
3254 2258 15000 Trick Attack
1972 7390 15000 Delirium`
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
// Burst statuses a synced player has instead: the level the listed one starts at, then the earlier status.
const KUNAIS_BANE = 3906;
const DELIRIUM = 3836;
const EARLIER: ReadonlyMap<number, readonly [number, number]> = new Map([
  [KUNAIS_BANE, [92, 3254]], // Trick Attack's status on the enemy
  [DELIRIUM, [96, 1972]],
]);

// Manafication raises damage from level 78, and not since 7.4: otherwise it is not a burst status.
const MANAFICATION = 1971;
const MANAFICATION_LEVEL = 78;
const burstOf = (job: string, patch: Patch | undefined, level: number) =>
  (burstByJob.get(job) ?? [])
    .filter(
      (id) =>
        id !== MANAFICATION ||
        (level >= MANAFICATION_LEVEL && !since(patch, "7.4")),
    )
    .map((id) => {
      const [from, earlier] = EARLIER.get(id) ?? [];
      return from && earlier && level < from ? earlier : id;
    })
    .filter((id) => learned(burstNames.get(id)?.actionId ?? 0, level, patch));

type Span = readonly [number, number];

// Burst statuses whose action is opened by the job gauge rather than its cooldown (Enshroud, Reawaken).
const GAUGE_OPENED = new Set([2593, 3670]);

// Technical Finish (status 1822) is a GCD; its cooldown is Technical Step's (15998).
const RECAST_FROM = new Map([[1822, 15998]]);
// Every Technical Finish action (16004 and Single to Quadruple, 16193-16196) presses status 1822.
const PRESSED_BY = new Map([[1822, [16004, 16193, 16194, 16195, 16196]]]);

// The cooldown that limits how often a burst status can be opened, or undefined when it does not apply: no
// cooldown known, two charges or more, a GCD, or opened by the gauge.
export function burstRecastMs(
  effectId: number,
  level = 100,
): number | undefined {
  const from = RECAST_FROM.get(effectId);
  const actionId = from ?? burstNames.get(effectId)?.actionId;
  const info = actionId ? actionInfo(actionId, level) : undefined;
  if (
    info?.recastMs === undefined ||
    (from === undefined && info.kind !== "ogcd") ||
    (info.charges ?? 0) >= 2 ||
    GAUGE_OPENED.has(effectId)
  )
    return undefined;
  return info.recastMs;
}

// A status lands up to this long after the cast that applied it.
const PRESS_LEAD_MS = 2000;

// A listed party buff window of a status; a met one always has a press (the status start if none logged).
export type WindowUses = Readonly<{
  fromMs: number;
  toMs: number;
  met: boolean;
  uses: readonly number[];
}>;

// Missed windows the cooldown put out of reach, in time order (true: left out). Each missed window gets the
// earliest press inside it that the cooldown allows after the presses before it; it counts only if that press
// fits before the window ends and leaves the next press that met a window on time. A press inside the window is
// required, so a press that only carried its status into the window is never assumed.
export function outOfReach(
  windows: readonly WindowUses[],
  recastMs: number,
): readonly boolean[] {
  let ready = Number.NEGATIVE_INFINITY;
  return windows.map((w, i) => {
    if (w.met) {
      ready = Math.max(ready, (w.uses.at(-1) ?? w.fromMs) + recastMs);
      return false;
    }
    const press = Math.max(w.fromMs, ready);
    const next =
      windows.slice(i + 1).find((x) => x.met)?.uses[0] ??
      Number.POSITIVE_INFINITY;
    if (press < w.toMs && press + recastMs <= next) {
      ready = press + recastMs;
      return false;
    }
    return true;
  });
}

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
  // Missed windows left out because the cooldown could not reach them (outOfReach); not in windows.
  cooling: readonly Readonly<{ fromMs: number; toMs: number }>[];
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
// listed (not dead in them, not starting in the last LATE_MS), those of them counted and those the cooldown put out
// of reach (outOfReach), and the status's own spans.
function statusWindows(
  row: Pick<ReportRow, "abbreviation" | "effects" | "level" | "skills">,
  durationMs: number,
  dead: readonly Span[],
  patch: Patch | undefined,
) {
  const level = row.level ?? 100;
  const party = row.effects.filter((e) => partyBuffs.has(e.effectId));
  const byId = new Map(row.effects.map((e) => [e.effectId, e]));
  return burstOf(row.abbreviation, patch, level).map((id) => {
    const group = partyBuffs.get(id);
    const others = party.filter((e) => partyBuffs.get(e.effectId) !== group);
    const windows = mergeSpans(
      others.flatMap((e) => e.spans),
      [],
    );
    const listed = windows.filter(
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
    const pressedBy = PRESSED_BY.get(id) ?? [info?.actionId];
    const logged = row.skills
      .filter((s) => !s.pet && pressedBy.includes(s.actionId))
      .flatMap((s) => s.times)
      .sort((a, b) => a - b);
    // Presses: the casts when logged; else each status span's start (a merged span hides later presses).
    const presses = logged.length ? logged : own.map(([from]) => from);
    const recastMs = burstRecastMs(id, level);
    const gone =
      recastMs === undefined
        ? listed.map(() => false)
        : outOfReach(
            listed.map(([fromMs, toMs]) => {
              const first = own.find(([a, b]) => a < toMs && b > fromMs);
              if (!first) return { fromMs, toMs, met: false, uses: [] };
              const uses = presses.filter(
                (p) => p >= first[0] - PRESS_LEAD_MS && p < toMs,
              );
              // No cast logged for it (pressed before the log, or landed late): the status start stands in.
              return {
                fromMs,
                toMs,
                met: true,
                uses: uses.length ? uses : [first[0]],
              };
            }),
            recastMs,
          );
    return {
      id,
      name: byId.get(id)?.name ?? info?.name ?? String(id),
      actionId: info?.actionId ?? 0,
      fromCasts,
      others,
      windows,
      listed,
      counted: listed.filter((_, i) => !gone[i]),
      cooling: listed.filter((_, i) => gone[i]),
      own,
    };
  });
}

// Burst statuses (xivanalysis buff windows, burst-data.ts) against the party buff windows the player had: unions of
// party buff spans, never counting a buff against its own group (Litany with Litany, either Embolden id).
// Below level 100 only what is learned is checked; undefined below MIN_LEVEL.
export function burstCheck(
  row: Pick<ReportRow, "abbreviation" | "effects" | "level" | "skills">,
  durationMs: number,
  dead: readonly Span[],
  patch?: Patch,
): BurstCheck | undefined {
  if (row.level !== undefined && row.level < MIN_LEVEL) return undefined;
  const party = row.effects.filter((e) => partyBuffs.has(e.effectId));
  const byId = new Map(row.effects.map((e) => [e.effectId, e]));
  let skipped = 0;
  const statuses = statusWindows(row, durationMs, dead, patch).map((w) => {
    skipped = Math.max(skipped, w.windows.length - w.listed.length);
    return Object.freeze({
      effectId: w.id,
      name: w.name,
      actionId: w.actionId,
      fromCasts: w.fromCasts,
      uses: w.own.length,
      windows: w.counted.length,
      cooling: Object.freeze(
        w.cooling.map(([fromMs, toMs]) => Object.freeze({ fromMs, toMs })),
      ),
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
  | { kind: "cooling" }
  | { kind: "none" }
>;

// The burst table: one row per party buff window (the listed windows of all statuses, merged where they overlap)
// and per status whether it was up then; the potion column marks a potion overlapping the row.
export function burstRows(
  row: Pick<ReportRow, "abbreviation" | "effects" | "level" | "skills">,
  durationMs: number,
  dead: readonly Span[],
  patch?: Patch,
) {
  if (row.level !== undefined && row.level < MIN_LEVEL) return undefined;
  const list = statusWindows(row, durationMs, dead, patch);
  const potions =
    row.effects.find((e) => e.effectId === MEDICATED)?.spans ?? [];
  const merged = mergeSpans(
    list.flatMap((w) => w.listed),
    [],
  );
  const cell = (w: (typeof list)[number], from: number, to: number) => {
    if (w.cooling.some(([a, b]) => a < to && b > from))
      return Object.freeze({ kind: "cooling" as const });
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
