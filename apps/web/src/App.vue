<script setup lang="ts">
import { registerSW } from "virtual:pwa-register";
import { Activity } from "@lucide/vue";
import type { LogHeader } from "@review/source-act";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import type { BurstStatus, PotionUse } from "./burst";
import type { CooldownUse } from "./cooldowns";
import DamageTimeline from "./DamageTimeline.vue";
import GameIcon from "./GameIcon.vue";
import { GCD_LOCK_MS, MIN_GCD_INTERVALS } from "./gcd";
import {
  actionName,
  HTML_LANG,
  LOCALE_KEY,
  LOCALES,
  type LocaleChoice,
  pickLocale,
  readLocale,
  setLocale,
  storeLocale,
} from "./i18n";
import { actionIcon, jobIcon } from "./icons";
import { type Advice, personalAnalysis } from "./personal";
import type { WorkerMessage, WorkerRequest } from "./read-batch";
import {
  type DeathReport,
  type DeathSource,
  type EffectUptime,
  groupFiles,
  type RecapReport,
  type Report,
  type SkillRow,
} from "./report";
import { mitigationNames } from "./statuses";
import { supportOf } from "./support";
import {
  applyScheme,
  localStore,
  readScheme,
  SCHEME_KEY,
  type Scheme,
} from "./theme";
import {
  killingBlow,
  statusesAt,
  type WindowEvent,
  windowEvents,
} from "./timeline";
import { fightTrends } from "./trends";

const { t, locale } = useI18n();
// One entry per chosen file, in reading order; replaced as a whole on every change.
type Entry = Readonly<{
  file: File;
  state: "waiting" | "reading" | "done" | "error";
  read: number;
  header: LogHeader | undefined;
  report: Report | undefined;
  // True while report holds only the windows read so far, and after reading was stopped part way.
  partial: boolean;
  failure: string | undefined;
  // Manual corrections kept for this visit only; the analysis does not use them yet.
  region: string;
  version: string;
}>;
const entries = shallowRef<readonly Entry[]>([]);
// Files dropped at the last pick because they were chosen before.
const duplicates = ref(0);
// Actor id to player number, carried from file to file so a player keeps one number.
let players: [number, number][] = [];
// The map of the latest partial report, which numbers it if reading stops before the file is done.
let partialPlayers: [number, number][] = [];
const selected = ref<string>();
// The member whose personal analysis is open; undefined shows the team overview.
const person = ref<number>();
// The death whose recap is open, as "windowKey:index".
const openDeath = ref<string>();
// Party buff columns per status id instead of merged per cactbot entry.
const splitIds = ref(false);
// Character names instead of player numbers; off by default and never stored.
const showNames = ref(false);
const label = (player: number) => {
  if (showNames.value)
    for (const e of [...entries.value].reverse()) {
      const name = e.report?.names[player];
      if (name) return name;
    }
  return t("player", { n: player });
};
let worker: Worker | undefined;
// A newer version is downloaded and waits; the bar offers to switch to it.
const updateReady = ref(false);
const updateSW = registerSW({
  onNeedRefresh() {
    updateReady.value = true;
  },
});

// Formats follow the shown language; computed so a switch re-renders them.
const formats = computed(() => ({
  number: new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 }),
  clock: new Intl.DateTimeFormat(locale.value, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  }),
  day: new Intl.DateTimeFormat(locale.value, {
    month: "numeric",
    day: "numeric",
  }),
}));
const number = { format: (n: number) => formats.value.number.format(n) };
const clock = { format: (ms: number) => formats.value.clock.format(ms) };
const day = { format: (ms: number) => formats.value.day.format(ms) };
const kindText = (kind: SkillRow["kind"]) =>
  kind === "other" ? "—" : t(`kind.${kind}`);
// Table recast in seconds, with the charge count when an action stores more than one use.
const recastText = (k: SkillRow) =>
  k.recastMs === undefined
    ? "—"
    : (k.charges ?? 0) > 1
      ? t("recast.charges", { s: k.recastMs / 1000, n: k.charges })
      : t("recast.base", { s: k.recastMs / 1000 });
const list = (items: readonly string[]) => items.join(t("listSep"));
// Action names in the shown language; the logged name until that language's names arrive or when one is missing.
const skillName = (id: number, logged: string) =>
  actionName(id, logged) || t("noName");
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
// The plugin's region setting names; others are shown as written.
const REGIONS = ["Global", "TraditionalChinese", "Chinese", "Korean"];
const regionText = (region: string | undefined) =>
  region === undefined
    ? t("notRecorded")
    : REGIONS.includes(region)
      ? t(`region.${region}`)
      : region;
const busy = computed(() =>
  entries.value.some((e) => e.state === "waiting" || e.state === "reading"),
);
const supportText = (e: Entry) => {
  const s = supportOf(e.header, e.region, e.version);
  return s.verified
    ? t("support.verified", {
        region: regionText(s.region),
        version: s.version,
      })
    : t("support.unverified", {
        list: list(s.missing.map((m) => t(`support.${m}`))),
      });
};
const statusText = (e: Entry) => {
  if (e.state === "waiting") return t("file.waiting");
  const windows = e.report?.windows.length ?? 0;
  if (e.state === "reading")
    return (
      t("file.reading", { read: mb(e.read), size: mb(e.file.size) }) +
      (e.report ? t("file.readingWindows", { n: windows }, windows) : "")
    );
  if (e.state === "error") return t("file.error", { reason: e.failure });
  if (e.report === undefined) return t("file.notAct");
  if (e.partial)
    return t(
      "file.stopped",
      { read: mb(e.read), size: mb(e.file.size), n: windows },
      windows,
    );
  return t("file.windows", { n: windows }, windows);
};
const formatText = (header: LogHeader | undefined) =>
  header?.plugin === undefined
    ? t("file.noPlugin")
    : t("file.plugin", { version: header.plugin });
// Stays with only empty or invalid windows (fields, towns) fold away below the rest.
const groups = computed(() => {
  const all = groupFiles(entries.value.map((e) => e.report));
  const active = all.filter((g) =>
    g.windows.some((w) => w.status === "summary"),
  );
  return { all, active, idle: all.filter((g) => !active.includes(g)) };
});
// Legends add the date once the windows span more than one day.
const manyDays = computed(
  () => new Set(groups.value.all.map((g) => day.format(g.startMs))).size > 1,
);
const groupTime = (ms: number) =>
  manyDays.value ? `${day.format(ms)} ${clock.format(ms)}` : clock.format(ms);
const showIdle = ref(false);
const shownGroups = computed(() =>
  showIdle.value || groups.value.active.length === 0
    ? [...groups.value.active, ...groups.value.idle]
    : groups.value.active,
);
const current = computed(() =>
  groups.value.all
    .flatMap((g) => g.windows)
    .find((w) => w.key === selected.value),
);
const trends = computed(() => fightTrends(groups.value.all));
type Trend = NonNullable<ReturnType<(typeof trends.value)["get"]>>;
const pullResult = (p: Trend["pulls"][number]) =>
  p.window.outcome === "clear"
    ? t("groups.clear")
    : t(p.window.outcome === "wipe" ? "groups.wipeAt" : "trend.left", {
        hp: remaining(p.remaining),
      });
const trendSummary = (trend: Trend) =>
  [
    t("trend.count", {
      zone: trend.zone?.name || t("groups.unknownZone"),
      target: trend.target,
      n: trend.pulls.length,
    }),
    trend.bestWipe === undefined
      ? undefined
      : t("trend.best", { hp: remaining(trend.bestWipe) }),
    trend.firstClear === undefined
      ? t("trend.noClear")
      : t("trend.firstClear", { n: trend.firstClear }),
  ]
    .filter((x) => x !== undefined)
    .join(t("partSep"));
const trend = computed(() =>
  current.value ? trends.value.get(current.value.key) : undefined,
);
const elapsed = (ms: number) =>
  `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;
const deathCount = (player: number) =>
  current.value?.deaths.filter((d) => d.player === player).length ?? 0;
const jobOf = (player: number) => {
  const job = current.value?.rows.find(
    (r) => r.player === player,
  )?.abbreviation;
  return job === undefined || job === "unknown" ? t("unknownJob") : job;
};
const sourceText = (source: DeathSource) =>
  source.kind === "enemy"
    ? source.name
    : source.kind === "player"
      ? label(source.player)
      : t("notRecorded");
// The first revive of the dead player after the death and before that player's next death.
const reviveText = (i: number) => {
  const w = current.value;
  const death = w?.deaths[i];
  if (!w || !death) return undefined;
  const next = w.deaths.find(
    (d, j) => j > i && d.player === death.player,
  )?.offsetMs;
  const revive = w.revives.find(
    (r) =>
      r.player === death.player &&
      r.offsetMs >= death.offsetMs &&
      (next === undefined || r.offsetMs < next),
  );
  if (!revive) return undefined;
  const after = ((revive.offsetMs - death.offsetMs) / 1000).toFixed(1);
  return revive.raiser === undefined
    ? t("revive.after", { s: after })
    : t("revive.afterBy", { s: after, raiser: label(revive.raiser) });
};
// One player's rebuilt gauges as table rows (seconds for a timer gauge); undefined for a job without a table.
const MAX_WASTE_TIMES = 6;
const gaugeView = computed(() => {
  const g = analysis.value?.gauges;
  if (!g) return undefined;
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level }),
    rows: g.tracks.map((track) => {
      const s = (x: number) =>
        track.timer ? t("seconds", { s: Math.round(x / 1000) }) : n(x);
      const times = track.wastes
        .slice(0, MAX_WASTE_TIMES)
        .map(([at]) => elapsed(at));
      const total = track.wastes.length;
      const down = Math.round(
        track.down.reduce((a, [x, y]) => a + y - x, 0) / 1000,
      );
      return {
        key: track.key,
        name: t(`gauge.${track.key}`),
        generated: s(track.generated),
        spent: track.timer ? "—" : s(track.spent),
        wasted: s(track.wasted),
        when:
          times.length === 0
            ? "—"
            : list(times) +
              (total > times.length
                ? t("gaugeTable.more", { n: total }, total)
                : ""),
        note: track.timer
          ? t(
              "gaugeTable.down",
              { n: track.down.length, s: down },
              track.down.length,
            )
          : track.shortfall > 0
            ? t("gaugeTable.shortfall", { n: n(track.shortfall) })
            : "—",
      };
    }),
  };
});
// GCD idle of the open member in the selected window, leaving out gaps around the player's deaths.
const MAX_GAPS = 5;
const idleView = computed(() => {
  const idle = analysis.value?.idle;
  if (!idle) return undefined;
  const share = ((idle.idleMs / (idle.spanMs || 1)) * 100).toFixed(1);
  const skipped =
    idle.skipped > 0
      ? t("idle.skipped", { n: idle.skipped }, idle.skipped)
      : "";
  const length = idle.estimateMs ?? GCD_LOCK_MS;
  const gcd =
    idle.estimateMs === undefined
      ? t("idle.noEstimate", { min: MIN_GCD_INTERVALS })
      : t("idle.estimate", { s: (idle.estimateMs / 1000).toFixed(2) });
  const down =
    idle.downtimeMs > 0
      ? t("idle.downtime", { time: seconds(idle.downtimeMs) })
      : "";
  const missed = Math.floor(idle.idleMs / length);
  return {
    summary: t(
      "idle.summary",
      {
        gcd,
        idle: seconds(idle.idleMs),
        span: elapsed(idle.spanMs),
        share,
        missed,
        skipped,
        down,
      },
      missed,
    ),
    gaps: [...idle.gaps]
      .sort((a, b) => b.idleMs - a.idleMs)
      .slice(0, MAX_GAPS)
      .map(
        (g) =>
          t("idle.gap", { at: elapsed(g.offsetMs), idle: seconds(g.idleMs) }) +
          (g.long ? t("idle.gapLong") : ""),
      ),
  };
});
// Windows where too many abilities delayed the next GCD; the longest delays first.
const weaveView = computed(() => {
  const all = analysis.value?.weaves;
  if (!all) return undefined;
  const bad = all.filter((b) => !b.long);
  const long = all.length - bad.length;
  if (all.length === 0) return undefined;
  const delay = bad.reduce((sum, b) => sum + b.delayMs, 0);
  const longText = long > 0 ? t("weave.long", { n: long }, long) : "";
  return {
    summary:
      (bad.length > 0
        ? t("weave.bad", { n: bad.length, delay: seconds(delay) }, bad.length)
        : t("weave.noneShort")) + (longText && t("sentenceSep") + longText),
    list: [...bad]
      .sort((a, b) => b.delayMs - a.delayMs)
      .slice(0, MAX_GAPS)
      .map((b) =>
        t(
          "weave.item",
          {
            at: elapsed(b.fromMs),
            weaves: b.weaves,
            allowed: b.allowed,
            delay: seconds(b.delayMs),
          },
          b.weaves,
        ),
      ),
  };
});
// Cooldowns of the open member that sat ready, damage skills first; at most MAX_COOLDOWNS lines.
const MAX_COOLDOWNS = 8;
const cooldownView = computed(() =>
  (analysis.value?.cooldowns ?? [])
    .filter((u) => u.heldMs > 0)
    .sort((a, b) => Number(b.dealsDamage) - Number(a.dealsDamage))
    .slice(0, MAX_COOLDOWNS)
    .map((u) => {
      const longest = u.held.reduce((a, b) =>
        b[1] - b[0] > a[1] - a[0] ? b : a,
      );
      const charges =
        u.charges > 1 ? t("cooldown.charges", { n: u.charges }, u.charges) : "";
      const early =
        u.early > 0 ? t("cooldown.early", { n: u.early }, u.early) : "";
      const base = u.levelCap ? "" : t("cooldown.base");
      const role = u.dealsDamage ? "" : t("cooldown.role");
      return {
        key: u.actionId,
        text: t(
          "cooldown.item",
          {
            name: cooldownName(u),
            recast: u.recastMs / 1000,
            charges,
            uses: u.uses,
            possible: u.possible,
            held: seconds(u.heldMs),
            from: elapsed(longest[0]),
            longest: seconds(longest[1] - longest[0]),
            early,
            base,
            role,
          },
          u.uses,
        ),
      };
    }),
);
// The timeline, for jumping to an advised stretch.
const timeline = ref<InstanceType<typeof DamageTimeline>>();
const personRow = computed(() =>
  person.value === undefined
    ? undefined
    : current.value?.rows.find((r) => r.player === person.value),
);
const analysis = computed(() =>
  current.value && person.value !== undefined
    ? personalAnalysis(current.value, person.value)
    : undefined,
);
// Opening a member keeps the window, timeline range and cursor; the timeline switches to that member's track.
const openPerson = async (player: number) => {
  person.value = player;
  timeline.value?.choose(player);
  await nextTick();
  document.getElementById("person")?.scrollIntoView({ block: "start" });
  document.getElementById("person")?.focus({ preventScroll: true });
};
const closePerson = async () => {
  const player = person.value;
  person.value = undefined;
  timeline.value?.choose("team");
  await nextTick();
  document.getElementById(`member-${player}`)?.focus();
};
// Another window keeps the member open when they are in it; the timeline resets its view, so choose again.
watch(
  () => current.value?.key,
  async () => {
    if (person.value === undefined) return;
    await nextTick();
    if (personRow.value === undefined) person.value = undefined;
    else timeline.value?.choose(person.value);
  },
);
const review = async (
  player: number | "team",
  a: { fromMs: number; toMs: number },
) => {
  timeline.value?.focus(player, a.fromMs, a.toMs);
  await nextTick();
  document.getElementById("timeline")?.scrollIntoView({ block: "start" });
  document.getElementById("timeline")?.focus({ preventScroll: true });
};
// A cooldown or shared group by its action names in the shown language.
const cooldownName = (u: CooldownUse) =>
  u.actionIds
    .map((id, i) => skillName(id, u.names[i] ?? ""))
    .join(t("nameSep"));
// Each advice in words: what and when, the basis, the likely effect and what to try next time.
const adviceText = (a: Advice) => {
  const end = current.value?.durationMs ?? 0;
  if (a.kind === "death") {
    const back =
      a.toMs < end
        ? t("advice.deathBack", { s: seconds(a.scoreMs) })
        : t("advice.deathNever", { s: seconds(a.scoreMs) });
    return {
      what: t("advice.deathWhat", {
        at: elapsed(a.fromMs),
        back,
        count:
          a.count > 1 ? t("advice.deathCount", { n: a.count }, a.count) : "",
      }),
      basis: t("advice.deathBasis"),
      next: t("advice.deathNext"),
      uncertain: false,
    };
  }
  if (a.kind === "idle")
    return {
      what: t("advice.idleWhat", {
        at: elapsed(a.fromMs),
        s: seconds(a.scoreMs),
        weave: a.weave
          ? t(
              "advice.idleWeave",
              { weaves: a.weave.weaves, allowed: a.weave.allowed },
              a.weave.weaves,
            )
          : "",
        count:
          a.count > 1 ? t("advice.idleCount", { n: a.count }, a.count) : "",
      }),
      basis: t("advice.idleBasis"),
      next: t("idle.next"),
      uncertain: false,
    };
  const u = a.cooldown;
  const used =
    a.toMs < end ? t("advice.cooldownUsed") : t("advice.cooldownNever");
  return {
    what: t(
      "advice.cooldownWhat",
      {
        name: u ? cooldownName(u) : "",
        at: elapsed(a.fromMs),
        s: seconds(a.scoreMs),
        used,
        uses: u?.uses ?? 0,
        possible: u?.possible ?? 0,
      },
      u?.uses ?? 0,
    ),
    basis: t("advice.cooldownBasis"),
    next: t("advice.cooldownNext"),
    uncertain: (u?.early ?? 0) > 0 || !u?.levelCap,
  };
};
// One line per main event of the selected window.
const eventText = (e: WindowEvent) => {
  if (e.kind === "phase") return t("event.phase", { n: e.phase });
  if (e.kind === "downtime")
    return t("event.downtime", { to: elapsed(e.toMs) });
  if (e.kind === "revive")
    return (
      t("event.revive", { player: label(e.player) }) +
      (e.raiser === undefined
        ? ""
        : t("event.reviveBy", { raiser: label(e.raiser) }))
    );
  const b = e.blow;
  const blow = b
    ? t("event.blow", {
        source:
          b.source.kind === "none"
            ? ""
            : t("event.blowSource", { source: sourceText(b.source) }),
        action: recapName(b),
        damage: number.format(b.damage),
        hp:
          b.hp === undefined
            ? ""
            : t("event.blowHp", { hp: number.format(b.hp) }),
      })
    : t("event.noBlow");
  return t("event.death", { player: label(e.player), blow });
};
const eventSpan = (e: WindowEvent) => ({
  fromMs: e.offsetMs,
  toMs: e.kind === "downtime" ? e.toMs : e.offsetMs,
});
const deathKey = (i: number) => `${current.value?.key}:${i}`;
// A marker on the timeline opens that death's recap and brings it into view.
const showDeath = async (i: number) => {
  openDeath.value = deathKey(i);
  await nextTick();
  document.getElementById(`death-${i}`)?.scrollIntoView({ block: "nearest" });
};
const toggleDeath = (i: number) => {
  openDeath.value = openDeath.value === deathKey(i) ? undefined : deathKey(i);
};
const recapName = (e: RecapReport) =>
  e.kind === "dot"
    ? t("recap.dot")
    : e.kind === "hot"
      ? t("recap.hot")
      : skillName(e.actionId, e.name);
// Statuses the player held just before the likely killing blow (else the death line).
const deathStatusText = (d: DeathReport) => {
  const row = current.value?.rows.find((r) => r.player === d.player);
  if (row === undefined) return undefined;
  const at = d.offsetMs + (killingBlow(d)?.offsetMs ?? 0);
  const held = statusesAt(
    row,
    at,
    mitigationNames(current.value?.rows ?? []),
  ).map(
    (s) =>
      (s.name || t("noName")) + (s.mitigation ? t("recap.mitigation") : ""),
  );
  const when = killingBlow(d) ? t("recap.beforeBlow") : t("recap.beforeDeath");
  return held.length > 0
    ? t("recap.statuses", { when, list: list(held) })
    : t("recap.noStatuses", { when });
};
// Damage per second of the shown window, on the same denominator as its DPS.
const perSecond = (damage: number) =>
  current.value?.durationMs ? damage / (current.value.durationMs / 1000) : 0;
const seconds = (ms: number) => t("seconds", { s: (ms / 1000).toFixed(1) });
// Burst statuses by their action's name in the shown language when one matches.
const burstName = (s: BurstStatus) =>
  s.actionId ? skillName(s.actionId, s.name) : s.name;
const burstText = (s: BurstStatus) =>
  s.windows === 0
    ? t("burst.noWindow", { name: burstName(s), uses: s.uses }, s.uses)
    : t(
        "burst.status",
        {
          name: burstName(s),
          uses: s.uses,
          windows: s.windows,
          hit: s.windows - s.missed.length,
        },
        s.uses,
      );
const potionText = (p: PotionUse) =>
  p.nearest === undefined
    ? t("burst.potionAlone", { name: p.name, at: elapsed(p.fromMs) })
    : p.coveredMs > 0
      ? t("burst.potion", {
          name: p.name,
          at: elapsed(p.fromMs),
          covered: seconds(p.coveredMs),
        })
      : t("burst.potionMiss", {
          name: p.name,
          at: elapsed(p.fromMs),
          buff: p.nearest.name,
          buffAt: elapsed(Math.max(0, p.fromMs + p.nearest.offsetMs)),
        });
// The logged HP is from before the line's effects, so damage at or above it can be the killing blow.
const lethal = (e: RecapReport) =>
  e.hp !== undefined && e.damage >= e.hp && e.damage > 0;
const hpText = (e: RecapReport) =>
  e.hp === undefined
    ? "—"
    : e.maxHp
      ? `${number.format(e.hp)}（${percent(e.hp / e.maxHp)}）`
      : number.format(e.hp);
// Party buffs keep their split column name, which adds the id when two share a name.
const effectName = (e: EffectUptime) =>
  current.value?.partyBuffs.find((c) => c.effectId === e.effectId)?.name ||
  e.name ||
  t("noName");
const buffColumns = computed(() =>
  splitIds.value
    ? (current.value?.partyBuffs ?? []).map((c) => c.name)
    : (current.value?.mergedBuffs ?? []).map((c) => c.name),
);

const patch = (index: number, change: Partial<Entry>) => {
  entries.value = entries.value.map((e, i) =>
    i === index ? Object.freeze({ ...e, ...change }) : e,
  );
};
function stop() {
  worker?.terminate();
  worker = undefined;
}
// Starts a worker for the waiting files; files added meanwhile wait for the next run.
function pump() {
  if (worker !== undefined) return;
  const batch = entries.value.flatMap((e, i) =>
    e.state === "waiting" ? [i] : [],
  );
  const first = batch[0];
  if (first === undefined) return;
  const own = new Worker(new URL("./report.worker.ts", import.meta.url), {
    type: "module",
  });
  worker = own;
  patch(first, { state: "reading" });
  own.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    if (worker !== own) return;
    const index = batch[data.file] as number;
    if (data.type === "progress") return patch(index, { read: data.bytes });
    if (data.type === "partial") {
      partialPlayers = data.players;
      patch(index, { header: data.header, report: data.report, partial: true });
      return selectFirst();
    }
    if (data.type === "error") {
      players = data.players;
      patch(index, { state: "error", failure: data.message });
    } else {
      players = data.players;
      patch(index, {
        state: "done",
        read: entries.value[index]?.file.size ?? 0,
        header: data.header,
        report: data.report,
        partial: false,
      });
      selectFirst();
    }
    const next = batch[data.file + 1];
    if (next !== undefined) return patch(next, { state: "reading" });
    stop();
    pump();
  };
  const request: WorkerRequest = {
    files: batch.map((i) => (entries.value[i] as Entry).file),
    players,
  };
  own.postMessage(request);
}
// Opens the first window with a summary, or the first window, when none is open yet.
function selectFirst() {
  if (selected.value !== undefined) return;
  const windows = groupFiles(entries.value.map((e) => e.report)).flatMap(
    (g) => g.windows,
  );
  selected.value = (
    windows.find((w) => w.status === "summary") ?? windows[0]
  )?.key;
}
// Adds files not chosen before (same name, size and time), in name order: ACT names files by date.
function open(list: FileList | null | undefined) {
  const known = new Set(
    entries.value.map(
      (e) => `${e.file.name}|${e.file.size}|${e.file.lastModified}`,
    ),
  );
  const picked = [...(list ?? [])];
  const fresh = picked.filter(
    (f) => !known.has(`${f.name}|${f.size}|${f.lastModified}`),
  );
  duplicates.value = picked.length - fresh.length;
  const added = fresh
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file) =>
      Object.freeze({
        file,
        state: "waiting" as const,
        read: 0,
        header: undefined,
        report: undefined,
        partial: false,
        failure: undefined,
        region: "",
        version: "",
      }),
    );
  entries.value = [...entries.value, ...added];
  pump();
}
// Stops reading; files already read stay, and so do the windows already shown of the file being read.
function cancel() {
  stop();
  // A kept partial report numbers players by its own map; later files go on from it.
  if (entries.value.some((e) => e.state === "reading" && e.report))
    players = partialPlayers;
  entries.value = entries.value.flatMap((e) =>
    e.state === "done" || e.state === "error"
      ? [e]
      : e.state === "reading" && e.report
        ? [Object.freeze({ ...e, state: "done" as const })]
        : [],
  );
}
function clear() {
  stop();
  entries.value = [];
  duplicates.value = 0;
  players = [];
  partialPlayers = [];
  selected.value = undefined;
}
// The whole page accepts a dropped file; the button covers keyboard and touch.
const drop = (event: DragEvent) => {
  event.preventDefault();
  open(event.dataTransfer?.files);
};
const allow = (event: DragEvent) => event.preventDefault();
// A chosen language or the browser's; switching keeps every selection. Only a choice is stored.
const language = ref<LocaleChoice>(readLocale(localStore));
const browserLocale = ref(pickLocale(navigator.languages));
const onLanguages = () => {
  browserLocale.value = pickLocale(navigator.languages);
};
const LANGUAGE_NAMES = {
  "zh-TW": "繁體中文",
  "zh-CN": "简体中文",
  en: "English",
  ja: "日本語",
} as const;
watch([language, browserLocale], ([choice, browser]) => {
  storeLocale(choice, localStore);
  void setLocale(choice === "auto" ? browser : choice);
});
// Light, dark or the OS setting; only the page's colors change, so selections stay.
const scheme = ref<Scheme>(readScheme(localStore));
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const systemDark = ref(darkQuery.matches);
const onSystem = () => {
  systemDark.value = darkQuery.matches;
};
const onStorage = (event: StorageEvent) => {
  if (event.key === SCHEME_KEY || event.key === null)
    scheme.value = readScheme(localStore);
  if (event.key === LOCALE_KEY || event.key === null)
    language.value = readLocale(localStore);
};
watch(scheme, (value) => {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta) applyScheme(value, meta, document.documentElement, localStore);
});
onMounted(() => {
  addEventListener("dragover", allow);
  addEventListener("drop", drop);
  addEventListener("storage", onStorage);
  addEventListener("languagechange", onLanguages);
  darkQuery.addEventListener("change", onSystem);
});
onBeforeUnmount(() => {
  stop();
  removeEventListener("dragover", allow);
  removeEventListener("drop", drop);
  removeEventListener("storage", onStorage);
  removeEventListener("languagechange", onLanguages);

  darkQuery.removeEventListener("change", onSystem);
});
</script>
<template>
  <main>
    <div v-if="updateReady" class="update" role="status">
      {{ t("update.ready") }}
      <button type="button" @click="updateSW(true)">
        {{ t("update.reload") }}
      </button>
      <button type="button" @click="updateReady = false">
        {{ t("update.later") }}
      </button>
    </div>
    <header>
      <Activity aria-hidden="true" />{{ t("app") }}
      <small>{{ t("privacy") }}</small>
    </header>
    <section>
      <div class="top">
        <h1>{{ t("files.heading") }}</h1>
        <label class="button">
          {{ entries.length ? t("files.add") : t("files.choose") }}
          <input
            type="file"
            accept=".log,.txt"
            multiple
            @change="
              open(($event.target as HTMLInputElement).files);
              ($event.target as HTMLInputElement).value = '';
            "
          >
        </label>
      </div>
      <p v-if="entries.length === 0">{{ t("files.empty") }}</p>
      <template v-else>
        <div class="scroll">
          <table class="files">
            <thead>
              <tr>
                <th>{{ t("files.file") }}</th>
                <th>{{ t("files.state") }}</th>
                <th>{{ t("files.format") }}</th>
                <th>{{ t("files.region") }}</th>
                <th>{{ t("files.version") }}</th>
                <th>{{ t("files.support") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(e, i) in entries" :key="i">
                <th scope="row">
                  {{ e.file.name }}<br><small>{{ size(e.file.size) }}</small>
                </th>
                <td
                  :data-label="t('files.state')"
                  :role="e.state === 'error' ? 'alert' : undefined"
                >
                  {{ statusText(e) }}
                </td>
                <td :data-label="t('files.format')">
                  {{ e.report ? formatText(e.header) : "—" }}
                </td>
                <td :data-label="t('files.region')">
                  <select
                    v-if="e.report"
                    :value="e.region"
                    :aria-label="t('files.regionOf', { file: e.file.name })"
                    @change="
                      patch(i, {
                        region: ($event.target as HTMLSelectElement).value,
                      })
                    "
                  >
                    <option value="">
                      {{
                        t("files.fromLog", {
                          region: regionText(e.header?.region),
                        })
                      }}
                    </option>
                    <option v-for="key in REGIONS" :key="key" :value="key">
                      {{ regionText(key) }}
                    </option>
                  </select>
                </td>
                <td :data-label="t('files.version')">
                  <input
                    v-if="e.report"
                    :value="e.version"
                    :aria-label="t('files.versionOf', { file: e.file.name })"
                    :placeholder="t('files.versionExample')"
                    size="6"
                    @change="
                      patch(i, {
                        version: ($event.target as HTMLInputElement).value,
                      })
                    "
                  >
                </td>
                <td :data-label="t('files.support')">
                  {{ e.report ? supportText(e) : "—" }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="top">
          <p>{{ t("files.note") }}</p>
          <label class="toggle">
            <input v-model="showNames" type="checkbox">
            {{ t("files.showNames") }}
          </label>
          <button v-if="busy" type="button" @click="cancel">
            {{ t("files.stop") }}
          </button>
          <button v-else type="button" @click="clear">
            {{ t("files.clear") }}
          </button>
        </div>
      </template>
      <p v-if="duplicates > 0">
        {{ t("files.duplicates", { n: duplicates }, duplicates) }}
      </p>
      <p v-if="entries.length > 0 && !busy && groups.all.length === 0">
        {{ t("files.noWindows") }}
      </p>
      <template v-if="groups.all.length > 0">
        <fieldset
          v-for="g in shownGroups"
          :key="g.windows[0]?.key"
          class="windows"
        >
          <legend>
            {{ g.zone?.name || t("groups.unknownZone") }} ·
            {{ groupTime(g.startMs) }}
            <template v-if="entries.length > 1">
              · {{ t("groups.file", { n: (g.windows[0]?.file ?? 0) + 1 }) }}
            </template>
            <template v-if="g.clears || g.wipes">
              · {{ t("groups.results", { clears: g.clears, wipes: g.wipes }) }}
            </template>
            <template v-if="g.bestWipe !== undefined">
              · {{ t("groups.best", { hp: remaining(g.bestWipe) }) }}
            </template>
          </legend>
          <button
            v-for="w in g.windows"
            :key="w.key"
            type="button"
            :aria-pressed="w.key === selected"
            :class="{ empty: w.status !== 'summary' }"
            @click="selected = w.key"
          >
            {{ w.index }}.
            {{ clock.format(w.startMs) }} ·
            {{ duration(w.durationMs) }}
            <span v-if="w.outcome === 'clear'" class="tag clear">{{
              t("groups.clear")
            }}</span>
            <span v-else-if="w.outcome === 'wipe'" class="tag wipe">{{
              w.progress
                ? t("groups.wipeAt", {
                    hp: remaining(w.progress.hp / w.progress.maxHp),
                  })
                : t("groups.wipe")
            }}</span>
            <span v-if="w.status !== 'summary'" class="tag">{{
              w.status === "no-skill-data"
                ? t("groups.noDamage")
                : t("groups.invalid")
            }}</span>
          </button>
        </fieldset>
        <button
          v-if="groups.idle.length > 0 && groups.active.length > 0"
          type="button"
          class="idle"
          :aria-expanded="showIdle"
          @click="showIdle = !showIdle"
        >
          {{
            t(
              showIdle ? "groups.hide" : "groups.show",
              { n: groups.idle.length },
              groups.idle.length,
            )
          }}
        </button>
        <template v-if="current?.status === 'summary'">
          <p aria-live="polite">
            <strong>{{ number.format(current.dps) }}</strong>
            {{ t("summary.dps", { damage: number.format(current.damage) }) }}
            <template v-if="current.progress">
              <br>{{
                t("summary.target", {
                  name: current.progress.name,
                  hp: remaining(current.progress.hp / current.progress.maxHp),
                })
              }}
            </template>
          </p>
          <section v-if="personRow" class="person" aria-labelledby="person">
            <h2 id="person" tabindex="-1">
              {{
                t("person.heading", {
                  player: label(personRow.player),
                  job:
                    personRow.abbreviation === "unknown"
                      ? t("unknownJob")
                      : personRow.abbreviation,
                  synced:
                    personRow.level !== undefined && personRow.level < 100
                      ? t("person.synced", { level: personRow.level })
                      : "",
                })
              }}
            </h2>
            <p>
              <button type="button" @click="closePerson">
                {{ t("person.back") }}
              </button>
            </p>
            <p>
              {{
                t(
                  "person.stats",
                  {
                    dps: number.format(personRow.dps),
                    share: (personRow.share * 100).toFixed(1),
                    deaths: deathCount(personRow.player),
                    taken: number.format(personRow.taken),
                  },
                  deathCount(personRow.player),
                )
              }}
              <template v-if="personRow.healing">
                {{
                  t("person.healing", {
                    healing: number.format(personRow.healing),
                    overheal: percent(personRow.overheal / personRow.healing),
                  })
                }}
              </template>
            </p>
            <div class="detail">
              <h3>{{ t("advice.title") }}</h3>
              <p v-if="!analysis?.advice.length">{{ t("advice.none") }}</p>
              <ol v-else class="advice">
                <li v-for="a in analysis?.advice ?? []" :key="a.kind">
                  <p>
                    <strong>{{ adviceText(a).what }}</strong>
                    <template v-if="adviceText(a).uncertain">
                      {{ t("advice.uncertain") }}
                    </template>
                  </p>
                  <p>{{ t("advice.basis", { text: adviceText(a).basis }) }}</p>
                  <p>{{ t("advice.next", { text: adviceText(a).next }) }}</p>
                  <p class="actions">
                    <button type="button" @click="review(personRow.player, a)">
                      {{
                        t("advice.review", {
                          from: elapsed(a.fromMs),
                          to: elapsed(a.toMs),
                        })
                      }}
                    </button>
                    <button
                      v-if="a.deathIndex !== undefined"
                      type="button"
                      @click="showDeath(a.deathIndex)"
                    >
                      {{ t("advice.recap") }}
                    </button>
                  </p>
                </li>
              </ol>
              <h3>{{ t("idle.title") }}</h3>
              <p v-if="!idleView">{{ t("idle.none") }}</p>
              <template v-else>
                <p>{{ idleView?.summary }}</p>
                <ul v-if="idleView?.gaps.length">
                  <li v-for="g in idleView?.gaps" :key="g">
                    {{ g }}
                  </li>
                </ul>
                <p>{{ t("idle.basis") }}</p>
                <p>{{ t("advice.next", { text: t("idle.next") }) }}</p>
              </template>
              <h3>{{ t("weave.title") }}</h3>
              <p v-if="!weaveView">{{ t("weave.none") }}</p>
              <template v-else>
                <p>{{ weaveView?.summary }}</p>
                <ul>
                  <li v-for="g in weaveView?.list" :key="g">
                    {{ g }}
                  </li>
                </ul>
                <p>{{ t("weave.basis") }}</p>
                <p>{{ t("weave.next") }}</p>
              </template>
              <h3>{{ t("cooldown.title") }}</h3>
              <p v-if="cooldownView.length === 0">{{ t("cooldown.none") }}</p>
              <template v-else>
                <ul>
                  <li v-for="c in cooldownView" :key="c.key">
                    {{ c.text }}
                  </li>
                </ul>
                <p>{{ t("cooldown.basis") }}</p>
                <p>{{ t("cooldown.data") }}</p>
                <p>{{ t("cooldown.next") }}</p>
              </template>
              <h3>{{ t("burst.title") }}</h3>
              <p v-if="!analysis?.burst">
                {{ t("burst.synced", { level: personRow.level ?? 0 }) }}
              </p>
              <p
                v-else-if="
                  !analysis.burst.statuses.length &&
                  !analysis.burst.potions.length
                "
              >
                {{ t("burst.none") }}
              </p>
              <template v-else>
                <ul class="burst">
                  <li v-for="b in analysis.burst.statuses" :key="b.effectId">
                    {{ burstText(b) }}
                    <template v-if="b.fromCasts">
                      {{ t("burst.fromCasts") }}
                    </template>
                    <template v-if="b.missed.length">
                      {{ t("burst.missed") }}
                      <span v-for="m in b.missed" :key="m.fromMs">
                        <button
                          type="button"
                          class="time"
                          @click="review(personRow.player, m)"
                        >
                          {{ elapsed(m.fromMs) }}
                        </button>
                        {{ t("burst.buffs", { names: list(m.names) }) }}
                      </span>
                    </template>
                  </li>
                  <li v-for="p in analysis.burst.potions" :key="p.fromMs">
                    {{ potionText(p) }}
                  </li>
                </ul>
                <p>{{ t("burst.basis") }}</p>
                <p v-if="analysis.burst.skipped">
                  {{
                    t(
                      "burst.skipped",
                      { n: analysis.burst.skipped },
                      analysis.burst.skipped,
                    )
                  }}
                </p>
              </template>
              <h3>{{ t("person.gaugeTitle") }}</h3>
              <template v-if="gaugeView">
                <div v-if="gaugeView?.rows.length" class="scroll">
                  <table class="skills">
                    <thead>
                      <tr>
                        <th>{{ t("person.gauge") }}</th>
                        <th>{{ t("person.generated") }}</th>
                        <th>{{ t("person.spent") }}</th>
                        <th>{{ t("person.wasted") }}</th>
                        <th>{{ t("person.wasteTimes") }}</th>
                        <th>{{ t("person.note") }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="g in gaugeView?.rows" :key="g.key">
                        <td>{{ g.name }}</td>
                        <td>{{ g.generated }}</td>
                        <td>{{ g.spent }}</td>
                        <td>{{ g.wasted }}</td>
                        <td>{{ g.when }}</td>
                        <td>{{ g.note }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-if="gaugeView?.missing">
                  {{ gaugeView?.missing }}
                </p>
                <p>{{ t("person.gaugeBasis") }}</p>
                <p>{{ t("person.gaugeNext") }}</p>
              </template>
              <p v-else>{{ t("person.noGauge") }}</p>
              <h3>{{ t("person.defensiveTitle") }}</h3>
              <p v-if="(analysis?.defensives ?? []).length === 0">
                {{ t("person.noDefensive") }}
              </p>
              <template v-else>
                <div class="scroll">
                  <table class="skills">
                    <thead>
                      <tr>
                        <th>{{ t("person.skill") }}</th>
                        <th>{{ t("person.used") }}</th>
                        <th>{{ t("person.possible") }}</th>
                        <th>{{ t("person.useTimes") }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr v-for="d in analysis?.defensives" :key="d.actionId">
                        <td>
                          <GameIcon :src="actionIcon(d.actionId)" />{{
                            skillName(d.actionId, d.name)
                          }}
                        </td>
                        <td>{{ d.uses }}</td>
                        <td>{{ d.possible ?? "—" }}</td>
                        <td>
                          {{ list(d.times.map((at) => elapsed(at))) || "—" }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p>{{ t("person.defensiveBasis") }}</p>
                <p>{{ t("person.defensiveNext") }}</p>
              </template>
              <h3>{{ t("person.skillsTitle") }}</h3>
              <p v-if="personRow.skills.length === 0">
                {{ t("person.noSkills") }}
              </p>
              <div v-else class="scroll">
                <table class="skills">
                  <thead>
                    <tr>
                      <th>{{ t("person.skill") }}</th>
                      <th>{{ t("person.type") }}</th>
                      <th>{{ t("person.baseRecast") }}</th>
                      <th>{{ t("person.casts") }}</th>
                      <th>{{ t("person.damage") }}</th>
                      <th>{{ t("person.share") }}</th>
                      <th>{{ t("person.heal") }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="k in personRow.skills"
                      :key="`${k.pet}:${k.actionId}`"
                    >
                      <td>
                        <GameIcon
                          :src="k.pet ? undefined : actionIcon(k.actionId)"
                        />{{ skillName(k.actionId, k.name)
                        }}<template v-if="k.pet">{{ t("pet") }}</template>
                      </td>
                      <td>{{ kindText(k.kind) }}</td>
                      <td>{{ recastText(k) }}</td>
                      <td>{{ k.casts }}</td>
                      <td>
                        {{ k.damage ? number.format(k.damage) : "—" }}
                      </td>
                      <td>
                        {{
                          k.damage && personRow.damage
                            ? `${((k.damage / personRow.damage) * 100).toFixed(1)}%`
                            : "—"
                        }}
                      </td>
                      <td>
                        {{ k.heal ? number.format(k.heal) : "—" }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <h3>{{ t("person.statusTitle") }}</h3>
              <p v-if="personRow.effects.length === 0">
                {{ t("person.noStatus") }}
              </p>
              <ul v-else>
                <li
                  v-for="e in personRow.effects"
                  :key="e.effectId"
                  :class="{ party: e.party }"
                >
                  <span>{{ effectName(e) }}</span>
                  <span>{{ percent(e.share) }}</span>
                </li>
              </ul>
            </div>
          </section>
          <template v-else>
            <label
              v-if="current.partyBuffs.length !== current.mergedBuffs.length"
              class="toggle"
            >
              <input v-model="splitIds" type="checkbox">
              {{ t("members.splitIds") }}
            </label>
            <div class="scroll">
              <table class="members">
                <thead>
                  <tr>
                    <th>{{ t("members.member") }}</th>
                    <th>{{ t("members.job") }}</th>
                    <th>{{ t("members.share") }}</th>
                    <th>DPS</th>
                    <th>aDPS</th>
                    <th>nDPS</th>
                    <th>rDPS</th>
                    <th>{{ t("members.taken") }}</th>
                    <th>{{ t("members.healing") }}</th>
                    <th>{{ t("members.overheal") }}</th>
                    <th>{{ t("members.deaths") }}</th>
                    <th v-for="(name, i) in buffColumns" :key="i" class="buff">
                      {{ name }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="row in current.rows" :key="row.player">
                    <tr>
                      <th scope="row">
                        <button
                          :id="`member-${row.player}`"
                          type="button"
                          class="player"
                          @click="openPerson(row.player)"
                        >
                          {{ label(row.player) }}
                        </button>
                      </th>
                      <td class="job">
                        <GameIcon :src="jobIcon(row.abbreviation)" />{{
                          row.abbreviation === "unknown"
                            ? t("unknownJob")
                            : row.abbreviation
                        }}
                      </td>
                      <td>
                        <div class="bar">
                          <span
                            :style="{ width: `${row.share * 100}%` }"
                          ></span>
                        </div>
                        <span class="share"
                          >{{ (row.share * 100).toFixed(1) }}%</span
                        >
                      </td>
                      <td>{{ number.format(row.dps) }}</td>
                      <td>
                        {{ number.format(perSecond(row.damage - row.single)) }}
                      </td>
                      <td>
                        {{
                          number.format(perSecond(row.damage - row.external))
                        }}
                      </td>
                      <td>
                        {{
                          number.format(
                            perSecond(row.damage - row.external + row.given),
                          )
                        }}
                      </td>
                      <td>{{ row.taken ? number.format(row.taken) : "—" }}</td>
                      <td>
                        {{ row.healing ? number.format(row.healing) : "—" }}
                      </td>
                      <td>
                        {{
                          row.healing
                            ? percent(row.overheal / row.healing)
                            : "—"
                        }}
                      </td>
                      <td>{{ deathCount(row.player) || "—" }}</td>
                      <td
                        v-for="(b, i) in splitIds ? row.buffs : row.mergedBuffs"
                        :key="i"
                        class="buff"
                      >
                        {{ b > 0 ? percent(b) : "—" }}
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
            <p>{{ t("members.rdpsNote") }}</p>
            <p v-if="current.givenOutside > 0">
              {{
                t("members.givenOutside", {
                  dps: number.format(perSecond(current.givenOutside)),
                })
              }}
            </p>
            <p v-if="current.partyBuffs.length > 0">
              {{ t("members.buffNote") }}
            </p>
            <p v-else>{{ t("members.noBuffNote") }}</p>
            <h2>{{ t("events.title") }}</h2>
            <p v-if="windowEvents(current).length === 0">
              {{ t("events.none") }}
            </p>
            <ol v-else class="events">
              <li v-for="(e, i) in windowEvents(current)" :key="i">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(e.offsetMs) })"
                  @click="review('team', eventSpan(e))"
                >
                  {{ elapsed(e.offsetMs) }}
                </button>
                <span>{{ eventText(e) }}</span>
                <button
                  v-if="e.kind === 'death'"
                  type="button"
                  class="time"
                  @click="showDeath(e.deathIndex)"
                >
                  {{ t("events.recap") }}
                </button>
              </li>
            </ol>
            <p v-if="windowEvents(current).some((e) => e.kind === 'phase')">
              {{ t("events.phases") }}
            </p>
            <h2>{{ t("raidwide.title") }}</h2>
            <p v-if="current.raidwides.length === 0">
              {{ t("raidwide.none") }}
            </p>
            <div v-else class="scroll">
              <table class="raidwides">
                <thead>
                  <tr>
                    <th scope="col">{{ t("raidwide.time") }}</th>
                    <th scope="col">{{ t("raidwide.action") }}</th>
                    <th scope="col">{{ t("raidwide.hit") }}</th>
                    <th scope="col">{{ t("raidwide.average") }}</th>
                    <th scope="col">{{ t("raidwide.lowest") }}</th>
                    <th scope="col">{{ t("raidwide.cover") }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="(r, i) in current.raidwides" :key="i">
                    <th scope="row">
                      <button
                        type="button"
                        class="time"
                        :aria-label="
                          t('events.jump', { at: elapsed(r.offsetMs) })
                        "
                        @click="
                          review('team', {
                            fromMs: r.offsetMs - 5000,
                            toMs: r.offsetMs + 5000,
                          })
                        "
                      >
                        {{ elapsed(r.offsetMs) }}
                      </button>
                    </th>
                    <td>{{ skillName(r.actionId, r.action) }}</td>
                    <td>{{ r.hit }}</td>
                    <td>{{ number.format(r.damage / r.hit) }}</td>
                    <td>
                      {{ r.lowest === undefined ? "—" : percent(r.lowest) }}
                    </td>
                    <td>
                      <span v-if="r.unmitigated" class="tag">{{
                        t("raidwide.bare")
                      }}</span>
                      {{
                        r.coverage
                          .map((c) =>
                            t("raidwide.count", {
                              name: c.name,
                              n: c.count,
                              hit: r.hit,
                            }),
                          )
                          .join(t("nameSep"))
                      }}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
            <p v-if="current.raidwides.length > 0">{{ t("raidwide.note") }}</p>
            <template v-if="trend">
              <h2>{{ t("trend.title") }}</h2>
              <p>{{ trendSummary(trend) }}</p>
              <div class="scroll">
                <table class="trend">
                  <thead>
                    <tr>
                      <th scope="col">{{ t("trend.pull") }}</th>
                      <th scope="col">{{ t("trend.start") }}</th>
                      <th scope="col">{{ t("trend.duration") }}</th>
                      <th scope="col">{{ t("trend.result") }}</th>
                      <th scope="col">{{ t("trend.dps") }}</th>
                      <th scope="col">{{ t("trend.deaths") }}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="p in trend.pulls"
                      :key="p.window.key"
                      :class="{ now: p.window.key === current.key }"
                    >
                      <th scope="row">
                        <button
                          type="button"
                          :aria-pressed="p.window.key === current.key"
                          :aria-label="t('trend.open', { n: p.number })"
                          @click="selected = p.window.key"
                        >
                          {{ p.number }}
                        </button>
                      </th>
                      <td>{{ groupTime(p.window.startMs) }}</td>
                      <td>{{ duration(p.window.durationMs) }}</td>
                      <td>
                        {{ pullResult(p) }}
                        <div class="bar hp">
                          <span
                            :style="{ width: `${p.remaining * 100}%` }"
                          ></span>
                        </div>
                      </td>
                      <td>{{ number.format(p.window.dps) }}</td>
                      <td>{{ p.window.deaths.length }}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>{{ t("trend.note") }}</p>
            </template>
          </template>
          <h2 id="timeline" tabindex="-1">{{ t("timelineTitle") }}</h2>
          <DamageTimeline
            ref="timeline"
            :window="current"
            :label="label"
            @death="showDeath"
          />
          <p v-if="current.hot > 0">
            {{ t("hot", { amount: number.format(current.hot) }) }}
          </p>
          <h2>{{ t("deaths.title") }}</h2>
          <p v-if="current.deaths.length === 0">{{ t("deaths.none") }}</p>
          <ol v-else class="deaths">
            <li v-for="(d, i) in current.deaths" :id="`death-${i}`" :key="i">
              <div class="death">
                <span class="time">{{ elapsed(d.offsetMs) }}</span>
                <span>{{ label(d.player) }}（{{ jobOf(d.player) }}）</span>
                <span class="source">{{
                  t("deaths.source", { source: sourceText(d.source) })
                }}</span>
                <span v-if="d.afterEnd" class="tag">{{
                  t("deaths.afterEnd")
                }}</span>
                <span v-if="reviveText(i)" class="revived">{{
                  reviveText(i)
                }}</span>
                <button
                  type="button"
                  class="player"
                  :aria-expanded="openDeath === deathKey(i)"
                  @click="toggleDeath(i)"
                >
                  {{ t("deaths.recap") }}
                </button>
              </div>
              <template v-if="openDeath === deathKey(i)">
                <p v-if="deathStatusText(d)">{{ deathStatusText(d) }}</p>
                <p v-if="d.recap.length === 0">{{ t("deaths.noRecap") }}</p>
                <div v-else class="scroll">
                  <table class="recap">
                    <thead>
                      <tr>
                        <th>{{ t("deaths.offset") }}</th>
                        <th>{{ t("deaths.skill") }}</th>
                        <th>{{ t("deaths.from") }}</th>
                        <th>{{ t("deaths.value") }}</th>
                        <th>{{ t("deaths.hp") }}</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="(e, j) in d.recap"
                        :key="j"
                        :class="{ lethal: lethal(e) }"
                      >
                        <td>{{ seconds(e.offsetMs) }}</td>
                        <td>{{ recapName(e) }}</td>
                        <td>{{ sourceText(e.source) }}</td>
                        <td>
                          <span v-if="e.damage > 0" class="damage"
                            >−{{ number.format(e.damage) }}</span
                          >
                          <span v-if="e.heal > 0" class="heal"
                            >+{{ number.format(e.heal) }}</span
                          >
                          <span v-if="lethal(e)" class="tag">≥ HP</span>
                        </td>
                        <td>{{ hpText(e) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </li>
          </ol>
        </template>
        <p v-else-if="current?.status === 'no-skill-data'">
          {{ t("noSkillData") }}
        </p>
        <p v-else>{{ t("invalid") }}</p>
      </template>
    </section>
    <footer>
      <p>
        <label
          >{{ t("footer.scheme") }}
          <select v-model="scheme">
            <option value="system">
              {{
                t("footer.system", {
                  mode: systemDark ? t("footer.dark") : t("footer.light"),
                })
              }}
            </option>
            <option value="light">{{ t("footer.light") }}</option>
            <option value="dark">{{ t("footer.dark") }}</option>
            <option value="retro">{{ t("footer.retro") }}</option>
            <option value="parch">{{ t("footer.parch") }}</option>
          </select></label
        >
        <label
          >{{ t("footer.language") }}
          <select v-model="language">
            <option value="auto">
              {{ t("footer.auto", { name: LANGUAGE_NAMES[browserLocale] }) }}
            </option>
            <option
              v-for="l in LOCALES"
              :key="l"
              :value="l"
              :lang="HTML_LANG[l]"
            >
              {{ LANGUAGE_NAMES[l] }}
            </option>
          </select></label
        >
        <template v-if="locale !== 'zh-TW'">{{ t("footer.draft") }}</template>
      </p>
      {{ t("footer.method") }}
      <p>{{ t("footer.icons") }}</p>
      <p>{{ t("footer.names") }}</p>

      <p lang="en">
        Job and action icons and action data via XIVAPI. FINAL FANTASY is a
        registered trademark of Square Enix Holdings Co., Ltd. © SQUARE ENIX
      </p>
    </footer>
  </main>
</template>
<style scoped>
:global(body) {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font: 16px / 1.6 var(--font);
  font-variant-numeric: tabular-nums;
}
main {
  max-width: 780px;
  margin: auto;
  padding: 5vh 4vw;
}
header,
.top,
.windows {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  color: var(--accent);
  font-weight: 700;
  white-space: nowrap;
}
small {
  margin-left: auto;
  color: var(--muted);
  white-space: normal;
  text-align: right;
}
section {
  margin: 6vh 0 20px;
  padding: clamp(12px, 4vw, 40px);
  background: var(--panel);
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
}
.top {
  justify-content: space-between;
  flex-wrap: wrap;
}
h1 {
  font-size: 22px;
  margin: 0;
}
h1,
h2 {
  font-family: var(--display);
}
button,
.button {
  display: inline-flex;
  align-items: center;
  background: transparent;
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 0 12px;
  min-height: 44px;
  cursor: pointer;
  font: inherit;
}
select,
input:not([type]) {
  min-height: 36px;
  background: var(--bg);
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 6px;
  font: inherit;
}
.button:focus-within {
  outline: 2px solid var(--accent);
}
input[type="file"] {
  position: absolute;
  opacity: 0;
  width: 1px;
}
.windows {
  flex-wrap: wrap;
  margin: 20px 0;
  padding: 0;
  border: 0;
}
legend {
  color: var(--muted);
  font-size: 14px;
  margin-bottom: 8px;
}
button.empty {
  border-style: dashed;
  opacity: 0.6;
}
.tag {
  margin-left: 6px;
  font-size: 12px;
}
.revived {
  color: var(--good);
  font-size: 14px;
}
.tag.clear {
  color: var(--accent);
}
.tag.wipe {
  color: var(--bad);
}
button[aria-pressed="true"] .tag {
  color: inherit;
}
.windows + .windows {
  margin-top: 0;
}
button.idle {
  margin-bottom: 20px;
  font-size: 14px;
}
.share {
  display: inline-block;
  min-width: 6ch;
}
button[aria-pressed="true"] {
  color: var(--on-accent);
  background: var(--accent);
}
p,
footer,
thead {
  color: var(--muted);
  font-size: 14px;
}
strong {
  color: var(--strong);
  font-size: clamp(28px, 5vw, 42px);
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: right;
  white-space: nowrap;
}
td,
th {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
td + td,
th + th {
  padding-left: 12px;
}
th:first-child {
  text-align: left;
}
.update {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  padding: 8px 12px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  font-size: 14px;
}
.files {
  margin-top: 16px;
  font-size: 14px;
}
.files th,
.files td {
  text-align: left;
  vertical-align: top;
  white-space: normal;
}
.files th[scope="row"] {
  min-width: 11em;
  overflow-wrap: anywhere;
}
.files small {
  margin: 0;
  text-align: left;
}
.bar {
  display: inline-block;
  vertical-align: middle;
  width: clamp(34px, 18vw, 200px);
  margin-right: 8px;
  background: var(--line);
  border-radius: 3px;
  overflow: hidden;
}
.bar span {
  display: block;
  height: 7px;
  background: var(--accent);
}
.scroll {
  overflow-x: auto;
  container-type: inline-size;
}
.detail table {
  white-space: nowrap;
}
.members tbody th[scope="row"] {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: var(--panel);
}
@container (width < 480px) {
  .files,
  .files tbody,
  .files tr,
  .files th,
  .files td {
    display: block;
  }
  .files thead {
    display: none;
  }
  .files tr {
    padding: 8px 0;
    border-top: 1px solid var(--line);
  }
  .files th,
  .files td {
    padding: 2px 0;
    border: 0;
  }
  .files td + td {
    padding-left: 0;
  }
  .files td::before {
    content: attr(data-label) "：";
    color: var(--muted);
  }
}
.toggle {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  min-height: 32px;
  color: var(--muted);
  cursor: pointer;
}
.toggle input {
  accent-color: var(--accent);
}
button.player {
  min-height: 32px;
  padding: 0 8px;
  color: inherit;
}
button.player[aria-expanded="true"] {
  border-color: var(--accent);
}
.detail h3 {
  margin: 8px 0 4px;
  font-size: 14px;
}
.detail ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
  color: var(--muted);
}
.detail li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.detail li.party {
  color: var(--accent);
}
ol.advice {
  margin: 0;
  padding-left: 24px;
  font-size: 14px;
}
.advice > li {
  display: list-item;
  margin-bottom: 12px;
}
.advice p {
  margin: 2px 0;
}
.events {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
.events li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: baseline;
  padding: 4px 0;
  border-top: 1px solid var(--line);
}
.events button.time {
  min-height: 28px;
  padding: 0 8px;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
.advice strong {
  font-size: inherit;
}
.advice .actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}
.advice button {
  min-height: 32px;
  padding: 0 10px;
  color: inherit;
}
h2 {
  font-size: 18px;
  margin: 24px 0 8px;
}
.deaths {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
.deaths li {
  padding: 8px 0;
  border-top: 1px solid var(--line);
}
.death {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}
.death button {
  margin-left: auto;
}
.recap {
  margin-top: 8px;
  font-size: 13px;
}
.recap td,
.recap th {
  padding: 6px 0;
}
.recap td + td,
.recap th + th {
  padding-left: 12px;
}
.recap td:nth-child(2),
.recap td:nth-child(3),
.recap th:nth-child(2),
.recap th:nth-child(3) {
  text-align: left;
}
.recap .damage {
  color: var(--bad);
}
.recap .heal {
  color: var(--accent);
}
.recap tr.lethal td {
  color: var(--strong);
  font-weight: 600;
}
.deaths .time {
  min-width: 6ch;
  color: var(--accent);
}
.deaths .source {
  color: var(--muted);
}
.skills {
  margin-bottom: 12px;
  font-size: 13px;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td {
  padding: 4px 0;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills th {
  padding: 4px 0;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td + td {
  padding-left: 12px;
  text-align: right;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills th + th {
  padding-left: 12px;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td:first-child {
  text-align: left;
  white-space: normal;
}
.skills th:first-child {
  text-align: left;
  white-space: normal;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td:nth-child(2),
.skills th:nth-child(2) {
  text-align: left;
}
@media (max-width: 480px) {
  table {
    font-size: 14px;
  }
  .bar {
    width: 12vw;
  }
}
.bar.hp {
  margin: 0 0 0 8px;
}
.bar.hp span {
  background: var(--bad);
}
.trend tr.now > * {
  background: var(--select);
}
.trend th button {
  min-width: 3em;
}
.raidwides button.time {
  min-height: 28px;
  padding: 0 8px;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
.burst button.time {
  min-height: 28px;
  margin: 2px 4px 2px 0;
  padding: 0 8px;
  color: inherit;
}
</style>
