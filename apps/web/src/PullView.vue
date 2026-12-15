<script setup lang="ts">
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { BurstStatus, PotionUse } from "./burst";
import type { CooldownUse } from "./cooldowns";
import DamageTimeline from "./DamageTimeline.vue";
import { useFormat } from "./format";
import GameIcon from "./GameIcon.vue";
import { GCD_LOCK_MS, MIN_GCD_INTERVALS } from "./gcd";
import InfoTip from "./InfoTip.vue";
import { actionIcon } from "./icons";
import JobIcon from "./JobIcon.vue";
import ProgressRing from "./ProgressRing.vue";
import { type Advice, personalAnalysis } from "./personal";
import type {
  DeathReport,
  DeathSource,
  EffectUptime,
  FileWindow,
  RecapReport,
} from "./report";
import ScrollRegion from "./ScrollRegion.vue";
import { mitigationNames } from "./statuses";
import {
  type Finding,
  GCD_UPTIME_WARN,
  gcdUptime,
  missedBursts,
  pullDps,
  type SortKey,
  sortMembers,
  teamFindings,
} from "./team";
import {
  killingBlow,
  statusesAt,
  type WindowEvent,
  windowEvents,
  windowPhases,
} from "./timeline";
import type { FightTrend } from "./trends";

// One summarized window: the team overview, or one member's personal analysis when person is set.
const props = defineProps<{
  window: FileWindow;
  fight: FightTrend<FileWindow> | undefined;
  label: (player: number) => string;
}>();
const person = defineModel<number | undefined>("person");
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const {
  number,
  list,
  skillName,
  percent,
  remaining,
  duration,
  elapsed,
  seconds,
  kindText,
  recastText,
} = useFormat();
const current = computed(() => props.window);
const label = (player: number) => props.label(player);
// The death whose recap is open, as "windowKey:index".
const openDeath = ref<string>();
// Party buff columns per status id instead of merged per cactbot entry.
const splitIds = ref(false);
type Trend = FightTrend<FileWindow>;
const pullResult = (p: Trend["pulls"][number]) =>
  p.window.outcome === "clear"
    ? t("groups.clear")
    : t(p.window.outcome === "wipe" ? "groups.wipeAt" : "trend.left", {
        hp: remaining(p.remaining),
      });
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
        damage: number(b.damage),
        hp: b.hp === undefined ? "" : t("event.blowHp", { hp: number(b.hp) }),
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
      ? `${number(e.hp)}（${percent(e.hp / e.maxHp)}）`
      : number(e.hp);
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
// This pull among the fight's pulls, and its result for the header.
const pull = computed(() =>
  props.fight?.pulls.find((p) => p.window.key === current.value.key),
);
const left = computed(() =>
  current.value.progress
    ? current.value.progress.hp / current.value.progress.maxHp
    : undefined,
);
const phases = computed(() => windowPhases(current.value).length);
const best = computed(
  () =>
    current.value.outcome === "wipe" &&
    (props.fight?.pulls.length ?? 0) > 1 &&
    props.fight?.bestWipe === left.value,
);
// Per member: GCD uptime and missed party burst windows, from the memoized personal analysis.
const checks = computed(() =>
  current.value.rows.map((row) => {
    const a = personalAnalysis(current.value, row.player);
    return {
      player: row.player,
      uptime: gcdUptime(a?.idle),
      idleMs: a?.idle?.idleMs ?? 0,
      missed: missedBursts(a?.burst),
    };
  }),
);
const findings = computed(() => teamFindings(current.value, checks.value));
const jobLabel = (player: number) => `${label(player)}（${jobOf(player)}）`;
const findingText = (f: Finding) => {
  if (f.kind === "death") {
    const b = killingBlow(f.death);
    return {
      title: t("finding.death", {
        at: elapsed(f.death.offsetMs),
        player: jobLabel(f.death.player),
      }),
      detail: b
        ? t("finding.blow", { action: recapName(b), damage: number(b.damage) })
        : t("finding.noBlow"),
    };
  }
  if (f.kind === "raidwide")
    return {
      title: t("finding.raidwide", { n: f.count }, f.count),
      detail: t("finding.firstAt", { at: elapsed(f.offsetMs) }),
    };
  if (f.kind === "burst")
    return {
      title: t(
        "finding.burst",
        { player: label(f.player), n: f.missed },
        f.missed,
      ),
      detail: t("finding.openPerson"),
    };
  return {
    title: t("finding.gcd", {
      player: label(f.player),
      s: seconds(f.idleMs),
    }),
    detail: t("finding.uptime", { p: percent(f.uptime) }),
  };
};
const openFinding = (f: Finding) => {
  if (f.kind === "death") {
    tab.value = "events";
    void showDeath(f.deathIndex);
  } else if (f.kind === "raidwide") tab.value = "raid";
  else void openPerson(f.player);
};
// The tabs below the timeline; arrow keys move between them (roving tabindex).
const TABS = ["members", "raid", "events"] as const;
const tab = ref<(typeof TABS)[number]>("members");
const tabKey = async (event: KeyboardEvent) => {
  const step =
    event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
  if (!step) return;
  const next =
    TABS[(TABS.indexOf(tab.value) + step + TABS.length) % TABS.length];
  if (!next) return;
  tab.value = next;
  await nextTick();
  document.getElementById(`tab-${next}`)?.focus();
};
// Party buff uptime columns are extra detail, shown on request.
const showBuffs = ref(false);
const sortKey = ref<SortKey>("dps");
const sortDir = ref<"ascending" | "descending">("descending");
const COLUMNS: readonly { key: SortKey; label: string; tip?: string }[] = [
  { key: "dps", label: "DPS" },
  { key: "adps", label: "aDPS", tip: "members.adpsTip" },
  { key: "ndps", label: "nDPS", tip: "members.ndpsTip" },
  { key: "rdps", label: "rDPS", tip: "members.rdpsTip" },
];
const MORE_COLUMNS = ["gcd", "deaths", "taken", "healing"] as const;
const uptimeOf = (player: number) =>
  checks.value.find((c) => c.player === player)?.uptime;
const columnValue =
  (key: SortKey) => (row: (typeof current.value.rows)[number]) => {
    switch (key) {
      case "player":
        return row.player;
      case "dps":
        return row.dps;
      case "adps":
        return perSecond(row.damage - row.single);
      case "ndps":
        return perSecond(row.damage - row.external);
      case "rdps":
        return perSecond(row.damage - row.external + row.given);
      case "gcd":
        return uptimeOf(row.player);
      case "deaths":
        return deathCount(row.player);
      case "taken":
        return row.taken;
      case "healing":
        return row.healing;
    }
  };
const rows = computed(() =>
  sortMembers(current.value.rows, columnValue(sortKey.value), sortDir.value),
);
const sortBy = (key: SortKey) => {
  sortDir.value =
    sortKey.value !== key
      ? key === "player"
        ? "ascending"
        : "descending"
      : sortDir.value === "ascending"
        ? "descending"
        : "ascending";
  sortKey.value = key;
};
const sortStatus = computed(() =>
  t("members.sorted", {
    column:
      COLUMNS.find((c) => c.key === sortKey.value)?.label ??
      t(`members.${sortKey.value}`),
    direction: t(`members.${sortDir.value}`),
  }),
);
// Each pull's DPS for one member as bar heights; the shown pull stands out.
const history = (player: number) => {
  const values = pullDps(props.fight, player);
  const top = Math.max(...values.map((v) => v ?? 0), 1);
  const shown = pull.value?.number;
  const own = values[(shown ?? 1) - 1];
  const rank =
    own === undefined
      ? undefined
      : values.filter((v) => (v ?? 0) > own).length + 1;
  return {
    bars: values.map((v, i) => ({
      key: i,
      height: v === undefined ? 0 : Math.max(2, (v / top) * 100),
      now: i + 1 === shown,
    })),
    label:
      rank === undefined
        ? t("members.historyNone")
        : t("members.historyRank", { n: values.length, rank }),
  };
};
</script>

<template>
  <div class="pull" :class="{ railed: (fight?.pulls.length ?? 0) > 1 }">
    <nav
      v-if="fight && fight.pulls.length > 1"
      class="rail"
      :aria-label="t('pull.rail')"
    >
      <button
        v-for="p in fight.pulls"
        :key="p.window.key"
        type="button"
        :aria-current="p.window.key === current.key ? 'page' : undefined"
        @click="emit('select', p.window.key)"
      >
        <span class="rail-n">{{ p.number }}</span>
        <span class="rail-hp" aria-hidden="true">
          <span
            :class="p.window.outcome"
            :style="{
              width: `${p.window.outcome === 'clear' ? 100 : (1 - p.remaining) * 100}%`,
            }"
          ></span>
        </span>
        <span class="visually-hidden">{{ pullResult(p) }}</span>
      </button>
    </nav>
    <div class="main">
      <header class="pull-head">
        <ProgressRing
          v-if="current.outcome === 'clear'"
          :value="1"
          :label="t('groups.clear')"
          :size="76"
          :thickness="7"
          tone="good"
          >✓</ProgressRing
        >
        <ProgressRing
          v-else-if="left !== undefined"
          :value="left"
          :label="t('pull.bossHp')"
          :value-text="remaining(left)"
          :size="76"
          :thickness="7"
          tone="bad"
          >{{
            remaining(left)
          }}</ProgressRing
        >
        <div>
          <h1>
            {{
              pull && (fight?.pulls.length ?? 0) > 1
                ? t("session.pull", { n: pull.number })
                : current.zone?.name || t("groups.unknownZone")
            }}
          </h1>
          <p class="chips">
            <span v-if="current.outcome === 'clear'" class="chip good">{{
              t("groups.clear")
            }}</span>
            <span v-else-if="current.outcome === 'wipe'" class="chip bad"
              >{{ t("groups.wipe")
              }}<template v-if="phases > 1"
                >・{{ t("session.phase", { n: phases }) }}</template
              ></span
            >
            <span v-if="best" class="chip gold">{{ t("pull.best") }}</span>
          </p>
          <p class="sub">
            <template v-if="current.progress"
              >{{ current.progress.name }} ·
            </template>
            {{ duration(current.durationMs) }} ·
            {{ t("pull.teamDps", { dps: number(current.dps) }) }}
          </p>
        </div>
      </header>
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
                dps: number(personRow.dps),
                share: (personRow.share * 100).toFixed(1),
                deaths: deathCount(personRow.player),
                taken: number(personRow.taken),
              },
              deathCount(personRow.player),
            )
          }}
          <template v-if="personRow.healing">
            {{
              t("person.healing", {
                healing: number(personRow.healing),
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
              !analysis.burst.statuses.length && !analysis.burst.potions.length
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
                    {{ k.damage ? number(k.damage) : "—" }}
                  </td>
                  <td>
                    {{
                      k.damage && personRow.damage
                        ? `${((k.damage / personRow.damage) * 100).toFixed(1)}%`
                        : "—"
                    }}
                  </td>
                  <td>
                    {{ k.heal ? number(k.heal) : "—" }}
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
      <section
        v-if="!personRow"
        class="findings"
        :aria-label="t('finding.title')"
      >
        <p v-if="findings.length === 0" class="note">{{ t("finding.none") }}</p>
        <button
          v-for="(f, i) in findings"
          :key="i"
          type="button"
          class="finding"
          :class="f.kind"
          @click="openFinding(f)"
        >
          <strong>{{ findingText(f).title }}</strong>
          <span>{{ findingText(f).detail }}</span>
        </button>
      </section>
      <h2 id="timeline" tabindex="-1">{{ t("timelineTitle") }}</h2>
      <DamageTimeline
        ref="timeline"
        :window="current"
        :label="label"
        @death="showDeath"
      />
      <p v-if="current.hot > 0" class="note">
        {{ t("hot", { amount: number(current.hot) }) }}
      </p>
      <template v-if="!personRow">
        <div class="tabs" role="tablist" :aria-label="t('pull.details')">
          <button
            v-for="k in TABS"
            :id="`tab-${k}`"
            :key="k"
            type="button"
            role="tab"
            :aria-selected="tab === k"
            :aria-controls="`panel-${k}`"
            :tabindex="tab === k ? 0 : -1"
            @click="tab = k"
            @keydown="tabKey"
          >
            {{ t(`pull.tab.${k}`) }}
          </button>
        </div>
        <div
          v-if="tab === 'members'"
          id="panel-members"
          role="tabpanel"
          aria-labelledby="tab-members"
        >
          <div class="table-tools">
            <label v-if="buffColumns.length" class="switch">
              <input
                v-model="showBuffs"
                type="checkbox"
                switch
                role="switch"
                :aria-checked="showBuffs"
              >
              {{ t("members.buffs") }}
              <InfoTip :label="t('members.buffs')">
                {{ t("members.buffNote") }}
              </InfoTip>
            </label>
            <label
              v-if="
                showBuffs &&
                current.partyBuffs.length !== current.mergedBuffs.length
              "
              class="switch"
            >
              <input
                v-model="splitIds"
                type="checkbox"
                switch
                role="switch"
                :aria-checked="splitIds"
              >
              {{ t("members.splitIds") }}
            </label>
          </div>
          <p class="visually-hidden" role="status">{{ sortStatus }}</p>
          <ScrollRegion :label="t('pull.tab.members')">
            <table class="members">
              <thead>
                <tr>
                  <th
                    scope="col"
                    :aria-sort="sortKey === 'player' ? sortDir : undefined"
                  >
                    <button
                      type="button"
                      class="sort"
                      @click="sortBy('player')"
                    >
                      {{ t("members.member") }}
                    </button>
                  </th>
                  <th
                    v-for="c in COLUMNS"
                    :key="c.key"
                    scope="col"
                    class="num"
                    :aria-sort="sortKey === c.key ? sortDir : undefined"
                  >
                    <span class="head">
                      <button type="button" class="sort" @click="sortBy(c.key)">
                        {{ c.label }}
                      </button>
                      <InfoTip
                        v-if="c.tip"
                        :label="t('members.tipOf', { name: c.label })"
                      >
                        {{ t(c.tip) }}
                      </InfoTip>
                    </span>
                  </th>
                  <th
                    v-for="k in MORE_COLUMNS"
                    :key="k"
                    scope="col"
                    :class="{ num: k !== 'gcd' }"
                    :aria-sort="sortKey === k ? sortDir : undefined"
                  >
                    <button type="button" class="sort" @click="sortBy(k)">
                      {{ t(`members.${k}`) }}
                    </button>
                  </th>
                  <th scope="col">{{ t("members.history") }}</th>
                  <template v-if="showBuffs">
                    <th
                      v-for="(name, i) in buffColumns"
                      :key="i"
                      scope="col"
                      class="num"
                    >
                      {{ name }}
                    </th>
                  </template>
                </tr>
              </thead>
              <tbody>
                <tr v-for="row in rows" :key="row.player">
                  <th scope="row">
                    <button
                      :id="`member-${row.player}`"
                      type="button"
                      class="member"
                      @click="openPerson(row.player)"
                    >
                      <JobIcon :abbreviation="row.abbreviation" />
                      <span>{{ label(row.player) }}</span>
                      <span class="visually-hidden"
                        >（{{ jobOf(row.player) }}）</span
                      >
                    </button>
                  </th>
                  <td class="num">
                    <b>{{ number(row.dps) }}</b>
                    <small>{{
                      t("members.shareOf", { p: (row.share * 100).toFixed(1) })
                    }}</small>
                  </td>
                  <td class="num muted">
                    {{ number(perSecond(row.damage - row.single)) }}
                  </td>
                  <td class="num muted">
                    {{ number(perSecond(row.damage - row.external)) }}
                  </td>
                  <td class="num muted">
                    {{
                      number(perSecond(row.damage - row.external + row.given))
                    }}
                  </td>
                  <td>
                    <span v-if="uptimeOf(row.player) !== undefined" class="gcd">
                      <ProgressRing
                        :value="uptimeOf(row.player) ?? 0"
                        :label="t('members.gcd')"
                        :value-text="percent(uptimeOf(row.player) ?? 0)"
                        :size="22"
                        :thickness="4"
                        :tone="
                          (uptimeOf(row.player) ?? 1) < GCD_UPTIME_WARN
                            ? 'warn'
                            : 'accent'
                        "
                      />
                      {{ ((uptimeOf(row.player) ?? 0) * 100).toFixed(1) }}%
                    </span>
                    <template v-else>—</template>
                  </td>
                  <td class="num">{{ deathCount(row.player) || "—" }}</td>
                  <td class="num">{{ row.taken ? number(row.taken) : "—" }}</td>
                  <td class="num">
                    <template v-if="row.healing">
                      {{ number(row.healing) }}
                      <small>{{
                        t("members.overhealOf", {
                          p: percent(row.overheal / row.healing),
                        })
                      }}</small>
                    </template>
                    <template v-else>—</template>
                  </td>
                  <td>
                    <span
                      class="history"
                      role="img"
                      :aria-label="history(row.player).label"
                    >
                      <span
                        v-for="b in history(row.player).bars"
                        :key="b.key"
                        :class="{ now: b.now }"
                        :style="{ height: `${b.height}%` }"
                      ></span>
                    </span>
                  </td>
                  <template v-if="showBuffs">
                    <td
                      v-for="(b, i) in splitIds ? row.buffs : row.mergedBuffs"
                      :key="i"
                      class="num"
                    >
                      {{ b > 0 ? percent(b) : "—" }}
                    </td>
                  </template>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
          <p v-if="current.givenOutside > 0" class="note">
            {{
              t("members.givenOutside", {
                dps: number(perSecond(current.givenOutside)),
              })
            }}
          </p>
        </div>
        <div
          v-else-if="tab === 'raid'"
          id="panel-raid"
          role="tabpanel"
          aria-labelledby="tab-raid"
        >
          <p class="note">
            {{ t("raidwide.lead") }}
            <InfoTip :label="t('raidwide.tip')">{{
              t("raidwide.note")
            }}</InfoTip>
          </p>
          <p v-if="current.raidwides.length === 0" class="note">
            {{ t("raidwide.none") }}
          </p>
          <ScrollRegion v-else :label="t('raidwide.title')">
            <table class="raidwides">
              <thead>
                <tr>
                  <th scope="col">{{ t("raidwide.time") }}</th>
                  <th scope="col">{{ t("raidwide.action") }}</th>
                  <th scope="col" class="num">{{ t("raidwide.hit") }}</th>
                  <th scope="col" class="num">{{ t("raidwide.average") }}</th>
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
                  <td class="num">{{ r.hit }}</td>
                  <td class="num">{{ number(r.damage / r.hit) }}</td>
                  <td>
                    <span v-if="r.lowest !== undefined" class="lowest">
                      <span class="hpbar" aria-hidden="true">
                        <span
                          :class="{ low: r.lowest < 0.3 }"
                          :style="{ width: `${Math.max(0, r.lowest) * 100}%` }"
                        ></span>
                      </span>
                      {{ percent(r.lowest) }}
                    </span>
                    <template v-else>—</template>
                  </td>
                  <td>
                    <span v-if="r.unmitigated" class="chip bad">{{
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
          </ScrollRegion>
        </div>
        <div
          v-else
          id="panel-events"
          role="tabpanel"
          aria-labelledby="tab-events"
        >
          <p v-if="windowEvents(current).length === 0" class="note">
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
          <p
            v-if="windowEvents(current).some((e) => e.kind === 'phase')"
            class="note"
          >
            {{ t("events.phasesLead") }}
            <InfoTip :label="t('events.phasesTip')">{{
              t("events.phases")
            }}</InfoTip>
          </p>
        </div>
      </template>
      <template v-if="personRow || tab === 'events'">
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
                          >−{{ number(e.damage) }}</span
                        >
                        <span v-if="e.heal > 0" class="heal"
                          >+{{ number(e.heal) }}</span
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
    </div>
  </div>
</template>

<style scoped>
h1,
h2 {
  font-family: var(--display);
}
.revived {
  color: var(--good);
  font-size: 14px;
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
.detail table {
  white-space: nowrap;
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
.person {
  display: grid;
  gap: 8px;
  padding: clamp(12px, 3vw, 24px);
  background: var(--panel);
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
}
.person p,
.deaths,
.events {
  color: var(--muted);
  font-size: 14px;
}
.advice strong {
  color: var(--text);
}
</style>

<style scoped>
.pull {
  display: grid;
  gap: 24px;
}
.pull.railed {
  grid-template-columns: 64px minmax(0, 1fr);
}
.main {
  display: grid;
  gap: 16px;
  min-width: 0;
}
.rail {
  position: sticky;
  top: 72px;
  align-self: start;
  display: grid;
  gap: 4px;
  max-height: calc(100vh - 96px);
  overflow-y: auto;
}
.rail button {
  display: grid;
  gap: 4px;
  min-height: 0;
  padding: 6px;
  color: var(--muted);
  font-size: 13px;
}
.rail button[aria-current="page"] {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--text);
  font-weight: 600;
}
.rail-hp {
  display: block;
  height: 4px;
  border-radius: 2px;
  background: var(--hair);
  overflow: hidden;
}
.rail-hp span {
  display: block;
  height: 100%;
  background: var(--bad);
}
.rail-hp span.clear {
  background: var(--good);
}
.rail-hp span.unknown {
  background: var(--muted);
}
.pull-head {
  display: flex;
  align-items: center;
  gap: 20px;
}
.pull-head h1 {
  margin: 0;
  font: 700 clamp(24px, 4vw, 32px) / 1.2 var(--display);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0;
}
.chip {
  padding: 1px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--raise);
  color: var(--muted);
  font-size: 12px;
}
.chip.good {
  border-color: var(--good);
  color: var(--good);
}
.chip.bad {
  border-color: var(--bad);
  color: var(--bad);
}
.chip.gold {
  border-color: var(--gold);
  color: var(--text);
}
.sub,
.note {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
.findings {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 12px;
}
.finding {
  display: grid;
  justify-content: stretch;
  justify-items: start;
  align-content: start;
  gap: 4px;
  padding: 12px 14px;
  border: var(--bw) solid var(--hair);
  border-inline-start: 4px solid var(--warn);
  border-radius: var(--r);
  background: var(--panel);
  text-align: start;
}
.finding.death {
  border-inline-start-color: var(--bad);
}
.finding strong {
  font-size: 15px;
}
.finding span {
  color: var(--muted);
  font-size: 13px;
}
.tabs {
  display: flex;
  gap: 4px;
  border-bottom: 1px solid var(--line);
}
.tabs button {
  min-height: 40px;
  border: 0;
  border-bottom: 3px solid transparent;
  border-radius: 0;
  color: var(--muted);
}
.tabs button[aria-selected="true"] {
  border-bottom-color: var(--accent);
  color: var(--text);
  font-weight: 600;
}
[role="tabpanel"] {
  display: grid;
  gap: 12px;
  padding-top: 12px;
}
.table-tools {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 20px;
  font-size: 14px;
  color: var(--muted);
}
.switch {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  cursor: pointer;
}
.members,
.raidwides {
  min-width: 980px;
  font-size: 14px;
}
.members th,
.members td,
.raidwides th,
.raidwides td {
  padding: 8px 12px;
  border-top: 1px solid var(--hair);
  text-align: start;
  font-weight: 400;
  vertical-align: middle;
}
.members thead th,
.raidwides thead th {
  border-top: 0;
  background: var(--raise);
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.members .num,
.raidwides .num {
  text-align: end;
}
.members td.muted {
  color: var(--muted);
}
.members small {
  display: block;
  color: var(--muted);
  font-size: 11px;
}
.head {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.sort {
  min-height: 24px;
  padding: 0;
  border: 0;
  color: inherit;
  font: inherit;
}
.sort:hover {
  background: none;
  color: var(--text);
}
th[aria-sort] .sort {
  color: var(--text);
  font-weight: 600;
}
th[aria-sort="descending"] .sort::after {
  content: " ▾";
}
th[aria-sort="ascending"] .sort::after {
  content: " ▴";
}
.members tbody th[scope="row"] {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: var(--panel);
}
.member {
  justify-content: flex-start;
  gap: 8px;
  min-height: 32px;
  padding: 0 6px 0 0;
  border: 0;
  color: var(--text);
}
.gcd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.history {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 24px;
}
.history span {
  width: 6px;
  border-radius: 1px;
  background: var(--muted);
  opacity: 0.45;
}
.history span.now {
  background: var(--accent);
  opacity: 1;
}
.lowest {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.hpbar {
  display: inline-block;
  width: 80px;
  height: 6px;
  border-radius: 3px;
  background: var(--hair);
  overflow: hidden;
}
.hpbar span {
  display: block;
  height: 100%;
  background: var(--good);
}
.hpbar span.low {
  background: var(--bad);
}
@media (width < 720px) {
  .pull.railed {
    grid-template-columns: minmax(0, 1fr);
  }
  .rail {
    position: static;
    display: flex;
    max-height: none;
    overflow-x: auto;
  }
  .rail button {
    flex: 0 0 48px;
  }
}
</style>
