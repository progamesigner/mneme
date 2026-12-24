import { actionInfo, deepFreeze, partyBuffs } from "@review/source-act";
import { BURST_NAMES, BURST_ROWS } from "./burst-data";
import { learned, MIN_LEVEL } from "./level";
import { lastOf } from "./memo";
import { ownCasts, ownPart, spansOf } from "./own";
import { type Patch, since } from "./patch";
import type { ReportRow } from "./report";
import { mergeSpans, overlap, type Span } from "./spans";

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
  let ready = -Infinity;
  return windows.map((w, i) => {
    if (w.met) {
      ready = Math.max(ready, (w.uses.at(-1) ?? w.fromMs) + recastMs);
      return false;
    }
    const press = Math.max(w.fromMs, ready);
    const next = windows.slice(i + 1).find((x) => x.met)?.uses[0] ?? Infinity;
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

type BurstRow = Pick<
  ReportRow,
  "abbreviation" | "effects" | "level" | "skills"
>;
const meets =
  (from: number, to: number) =>
  ([a, b]: Span) =>
    a < to && b > from;
const partyEffects = (row: BurstRow) =>
  row.effects.filter((e) => partyBuffs.has(e.effectId));

// Per burst status of the player's job: the party buff windows it is checked against (others' groups only), those
// listed (not dead in them, not starting in the last LATE_MS), those of them counted and those the cooldown put out
// of reach (outOfReach), and the status's own spans. undefined below MIN_LEVEL.
const statusWindows = lastOf(
  (
    row: BurstRow,
    durationMs: number,
    dead: readonly Span[],
    patch: Patch | undefined,
  ) => {
    const { level = 100, effects } = row;
    if (level < MIN_LEVEL) return undefined;
    return burstOf(row.abbreviation, patch, level).map((id) => {
      const {
        actionId = 0,
        durationMs: lasts = 0,
        name,
      } = burstNames.get(id) ?? {};
      const logged = effects.find((e) => e.effectId === id);
      const others = partyEffects(row).filter(
        (e) => partyBuffs.get(e.effectId) !== partyBuffs.get(id),
      );
      const windows = mergeSpans(...others.map((e) => e.spans));
      const listed = windows.filter(
        ([from, to]) =>
          from < durationMs - LATE_MS && overlap(dead, from, to) === 0,
      );
      const castsOf = (ids: readonly number[]) =>
        ownCasts(row.skills)
          .filter((c) => ids.includes(c.id))
          .map((c) => c.at);
      const casts = actionId ? castsOf([actionId]) : [];
      const fromCasts = !logged && casts.length > 0 && lasts > 0;
      const own = fromCasts
        ? mergeSpans(
            casts.map((at) => [at, Math.min(at + lasts, durationMs)] as const),
          )
        : ownPart(logged);
      const pressed = castsOf(PRESSED_BY.get(id) ?? [actionId]);
      // Presses: the casts when logged; else each status span's start (a merged span hides later presses).
      const presses = pressed.length ? pressed : own.map(([from]) => from);
      const usesIn = ([fromMs, toMs]: Span): WindowUses => {
        const first = own.find(meets(fromMs, toMs))?.[0];
        if (first === undefined) return { fromMs, toMs, met: false, uses: [] };
        const uses = presses.filter(
          (p) => p >= first - PRESS_LEAD_MS && p < toMs,
        );
        // No cast logged for it (pressed before the log, or landed late): the status start stands in.
        return { fromMs, toMs, met: true, uses: uses.length ? uses : [first] };
      };
      const recastMs = burstRecastMs(id, level);
      const gone = recastMs ? outOfReach(listed.map(usesIn), recastMs) : [];
      return {
        id,
        name: logged?.name ?? name ?? String(id),
        actionId,
        fromCasts,
        others,
        windows,
        listed,
        counted: listed.filter((_, i) => !gone[i]),
        cooling: listed.filter((_, i) => gone[i]),
        own,
      };
    });
  },
);

// Burst statuses (xivanalysis buff windows, burst-data.ts) against the party buff windows the player had: unions of
// party buff spans, never counting a buff against its own group (Litany with Litany, either Embolden id).
// Below level 100 only what is learned is checked; undefined below MIN_LEVEL.
export function burstCheck(
  row: BurstRow,
  durationMs: number,
  dead: readonly Span[],
  patch?: Patch,
): BurstCheck | undefined {
  const list = statusWindows(row, durationMs, dead, patch);
  if (!list) return undefined;
  const party = partyEffects(row);
  const covering = mergeSpans(...party.map((e) => e.spans));
  const potion = row.effects.find((e) => e.effectId === MEDICATED);
  return deepFreeze({
    statuses: list.map((w) => ({
      effectId: w.id,
      name: w.name,
      actionId: w.actionId,
      fromCasts: w.fromCasts,
      uses: w.own.length,
      windows: w.counted.length,
      cooling: w.cooling.map(([fromMs, toMs]) => ({ fromMs, toMs })),
      missed: w.counted
        .filter((span) => overlap(w.own, ...span) === 0)
        .map(([fromMs, toMs]) => ({
          fromMs,
          toMs,
          names: [
            ...new Set(
              w.others
                .filter((e) => overlap(e.spans, fromMs, toMs) > 0)
                .map((e) => e.name),
            ),
          ],
        })),
    })),
    potions: (potion?.spans ?? []).map(([fromMs, toMs]) => ({
      name: potion?.name ?? "",
      fromMs,
      toMs,
      coveredMs: overlap(covering, fromMs, toMs),
      nearest: party
        .flatMap(({ name, spans }) =>
          spans.map(([from]) => ({ name, offsetMs: from - fromMs })),
        )
        .sort((a, b) => Math.abs(a.offsetMs) - Math.abs(b.offsetMs))[0],
    })),
    skipped: Math.max(
      0,
      ...list.map((w) => w.windows.length - w.listed.length),
    ),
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

type StatusWindows = NonNullable<ReturnType<typeof statusWindows>>[number];
// What a status did in the party buff window that [from, to] belongs to.
function burstCell(w: StatusWindows, from: number, to: number): BurstCell {
  if (w.cooling.some(meets(from, to))) return { kind: "cooling" };
  const window = w.counted.find(meets(from, to));
  if (!window) return { kind: "none" };
  const [opened, closed] = window;
  const atMs = w.own.find(meets(opened, closed))?.[0];
  if (atMs === undefined) {
    const next = w.own.find(([a]) => a >= opened && a <= closed + NEXT_USE_MS);
    return { kind: "miss", atMs: next?.[0] };
  }
  const lateMs = atMs - opened;
  return lateMs > LATE_START_MS
    ? { kind: "late", atMs, lateMs }
    : { kind: "hit", atMs };
}

// The burst table: one row per party buff window (the listed windows of all statuses, merged where they overlap)
// and per status whether it was up then; the potion column marks a potion overlapping the row.
export function burstRows(
  row: BurstRow,
  durationMs: number,
  dead: readonly Span[],
  patch?: Patch,
) {
  const list = statusWindows(row, durationMs, dead, patch);
  if (!list) return undefined;
  return deepFreeze({
    statuses: list.map(({ id, name, actionId }) => ({
      effectId: id,
      name,
      actionId,
    })),
    rows: mergeSpans(...list.map((w) => w.listed)).map(([fromMs, toMs]) => {
      const atMs = spansOf(row.effects, MEDICATED).find(
        meets(fromMs, toMs),
      )?.[0];
      return {
        fromMs,
        toMs,
        cells: list.map((w) => burstCell(w, fromMs, toMs)),
        potion:
          atMs === undefined
            ? { kind: "none" as const }
            : { kind: "hit" as const, atMs },
      };
    }),
  });
}
