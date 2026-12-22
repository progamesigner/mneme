import { computed, type InjectionKey, inject } from "vue";
import { useI18n } from "vue-i18n";
import { actionName } from "./i18n";
import type { NpcOwner, SkillRow } from "./report";

// Whether the page shows character names (the names switch); App provides it, and names show without it.
export const SHOW_NAMES: InjectionKey<() => boolean> = Symbol("showNames");

// Whether pull start times keep their time of day. A share without names keeps only each pull's date (shareSlice in
// share.ts moves every start to 00:00 UTC of the sharer's day), so its starts show as dates in UTC and no clock time.
export const TIME_OF_DAY: InjectionKey<() => boolean> = Symbol("timeOfDay");

// The NPC name to show, or undefined for a name a player typed for their own NPC (a chocobo companion) when the
// page hides names or a share without names left it out; pets keep the game's names.
export const shownNpcName = (
  name: string,
  owner: NpcOwner | undefined,
  showNames: boolean,
) => (owner?.custom && (!showNames || name === "") ? undefined : name);

// Number, time and name formats shared by the views; they follow the shown language.
export function useFormat() {
  const { t, te, locale } = useI18n();
  const showNames = inject(SHOW_NAMES, () => true);
  const timeOfDay = inject(TIME_OF_DAY, () => true);
  const formats = computed(() => ({
    number: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 }),
    clock: new Intl.DateTimeFormat(locale.value, {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hourCycle: "h23",
    }),
    minutes: new Intl.DateTimeFormat(locale.value, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
    day: new Intl.DateTimeFormat(locale.value, {
      month: "long",
      day: "numeric",
    }),
    date: new Intl.DateTimeFormat(locale.value, { dateStyle: "long" }),
    utcDay: new Intl.DateTimeFormat(locale.value, {
      month: "long",
      day: "numeric",
      timeZone: "UTC",
    }),
    monthDay: new Intl.DateTimeFormat(locale.value, {
      month: "short",
      day: "numeric",
    }),
    when: new Intl.DateTimeFormat(locale.value, {
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }),
    compact: new Intl.NumberFormat(locale.value, {
      notation: "compact",
      maximumSignificantDigits: 3,
    }),
  }));
  const number = (n: number) => formats.value.number.format(n);
  const clock = (ms: number) => formats.value.clock.format(ms);
  // Chinese dates put a space between digits and characters: 12 月 20 日.
  const spaced = (text: string) =>
    locale.value.startsWith("zh")
      ? text
          .replace(/(\d)(\p{Script=Han})/gu, "$1 $2")
          .replace(/(\p{Script=Han})(\d)/gu, "$1 $2")
      : text;
  const day = (ms: number) => spaced(formats.value.day.format(ms));
  const when = (ms: number) => spaced(formats.value.when.format(ms));
  // A day as its month (with its unit, as 12月) and its day of the month, for a date stacked in two lines.
  const monthDay = (ms: number) => {
    const parts = formats.value.monthDay.formatToParts(ms);
    const at = parts.findIndex((p) => p.type === "day");
    return {
      month: spaced(
        parts
          .slice(0, at)
          .map((p) => p.value)
          .join("")
          .trim(),
      ),
      day: parts[at]?.value ?? "",
    };
  };
  // A calendar date with its year, in this device's time zone: when a share was made or expires.
  const date = (ms: number) => spaced(formats.value.date.format(ms));
  // A pull's start: its day, its clock time, or both; only the date when the time of day is not known.
  const dateOnly = (ms: number) => spaced(formats.value.utcDay.format(ms));
  const startDay = (ms: number) => (timeOfDay() ? day(ms) : dateOnly(ms));
  // The days from one start to another; within one month the month is written once (12 月 18–20 日).
  const startDays = (from: number, to: number) => {
    const a = startDay(from);
    const b = startDay(to);
    if (a === b) return a;
    const shape = timeOfDay() ? formats.value.day : formats.value.utcDay;
    const pa = shape.formatToParts(from);
    const pb = shape.formatToParts(to);
    const month = (ps: Intl.DateTimeFormatPart[]) =>
      ps.find((p) => p.type === "month")?.value;
    const at = pa.findIndex((p) => p.type === "day");
    if (month(pa) !== month(pb) || at < 0)
      return t("session.range", { from: a, to: b });
    const dayB = pb.find((p) => p.type === "day")?.value ?? "";
    return spaced(
      pa.map((p, i) => (i === at ? `${p.value}–${dayB}` : p.value)).join(""),
    );
  };
  const startClock = (ms: number) => (timeOfDay() ? clock(ms) : dateOnly(ms));
  // A pull's start as hours and minutes (21:42); empty when the time of day is not known.
  const startTime = (ms: number) =>
    timeOfDay() ? formats.value.minutes.format(ms) : "";
  // Large totals (damage taken, healing) in three significant digits: 2.41M.
  const compact = (n: number) => formats.value.compact.format(n);
  const list = (items: readonly string[]) => items.join(t("listSep"));
  // Action names in the shown language; the logged name until that language's names arrive or when one is missing.
  const skillName = (id: number, logged: string) =>
    actionName(id, logged) || t("noName");
  const npcName = (name: string, owner: NpcOwner | undefined) =>
    shownNpcName(name, owner, showNames()) ?? t("companion");
  const percent = (share: number) => `${Math.round(share * 100)}%`;
  // Boss HP keeps one decimal: wipes near the end differ by fractions of a percent.
  const remaining = (share: number) => `${(share * 100).toFixed(1)}%`;
  const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
  const size = (bytes: number) =>
    bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${mb(bytes)} MB`;
  const duration = (ms: number | undefined) =>
    ms === undefined
      ? t("open")
      : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  const elapsed = (ms: number) =>
    `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;
  const seconds = (ms: number) => t("seconds", { s: (ms / 1000).toFixed(1) });
  const kindText = (kind: SkillRow["kind"]) =>
    kind === "other" ? "—" : t(`kind.${kind}`);
  // Table recast in seconds, with the charge count when an action stores more than one use.
  const recastText = (k: SkillRow) =>
    k.recastMs === undefined
      ? "—"
      : (k.charges ?? 0) > 1
        ? t("recast.charges", { s: k.recastMs / 1000, n: k.charges })
        : t("recast.base", { s: k.recastMs / 1000 });
  const job = (abbreviation: string) =>
    abbreviation === "unknown" ? t("unknownJob") : abbreviation;
  // The job's full name in the shown language; the abbreviation when the table has none.
  const jobName = (abbreviation: string) =>
    abbreviation === "unknown"
      ? t("unknownJob")
      : te(`jobName.${abbreviation}`)
        ? t(`jobName.${abbreviation}`)
        : abbreviation;
  return {
    number,
    clock,
    day,
    when,
    monthDay,
    date,
    startDay,
    startDays,
    startClock,
    startTime,
    compact,
    list,
    skillName,
    npcName,
    percent,
    remaining,
    mb,
    size,
    duration,
    elapsed,
    seconds,
    kindText,
    recastText,
    job,
    jobName,
  };
}
