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
import SideSheet from "./SideSheet.vue";
import { mitigationNames } from "./statuses";
import {
  burstAligned,
  damageSources,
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
  hpSteps,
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
// The death whose recap sheet is open, as "windowKey:index".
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
    idleMs: idle.idleMs,
    share,
    missed,
    gaps: [...idle.gaps].sort((a, b) => b.idleMs - a.idleMs).slice(0, MAX_GAPS),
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
    count: bad.length,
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
      const notes = [
        u.charges > 1
          ? t("cooldown.chargeCount", { n: u.charges }, u.charges)
          : "",
        u.early > 0 ? t("cooldown.early", { n: u.early }, u.early) : "",
        u.levelCap ? "" : t("cooldown.base"),
        u.dealsDamage ? "" : t("cooldown.role"),
      ].filter(Boolean);
      return {
        key: u.actionId,
        actionId: u.actionId,
        name: cooldownName(u),
        recast: u.recastMs / 1000,
        uses: u.uses,
        possible: u.possible,
        heldMs: u.heldMs,
        longest,
        notes: notes.join(t("sentenceSep")),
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
// A death marker, finding or list button opens that death's recap in the side sheet.
const showDeath = (i: number) => {
  openDeath.value = deathKey(i);
};
const sheetIndex = computed(() => {
  const i = current.value.deaths.findIndex(
    (_, j) => openDeath.value === deathKey(j),
  );
  return i < 0 ? undefined : i;
});
const sheetDeath = computed(() =>
  sheetIndex.value === undefined
    ? undefined
    : current.value.deaths[sheetIndex.value],
);
const RECAP_MS = 15000;
const sheetSteps = computed(() =>
  sheetDeath.value ? hpSteps(sheetDeath.value.recap, RECAP_MS) : [],
);
const sheetBlow = computed(() =>
  sheetDeath.value ? killingBlow(sheetDeath.value) : undefined,
);
const reviewDeath = (d: DeathReport) => {
  openDeath.value = undefined;
  void review(person.value ?? "team", {
    fromMs: d.offsetMs - RECAP_MS,
    toMs: d.offsetMs + 2000,
  });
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
// The open member's header: estimated GCD, burst windows hit, and the largest damage sources.
const MAX_SOURCES = 5;
const personBurst = computed(() => burstAligned(analysis.value?.burst));
const personUptime = computed(() => gcdUptime(analysis.value?.idle));
const sources = computed(() =>
  personRow.value
    ? damageSources(personRow.value.skills, MAX_SOURCES)
    : undefined,
);
const sourceShare = (damage: number) =>
  personRow.value?.damage ? damage / personRow.value.damage : 0;
const adviceKind = (a: Advice) =>
  a.kind === "death" ? t("advice.kindDeath") : t(`${a.kind}.title`);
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
    showDeath(f.deathIndex);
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
      <header v-if="!personRow" class="pull-head">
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
      <section v-if="personRow" class="person-head" aria-labelledby="person">
        <nav class="member-nav" :aria-label="t('nav.player')">
          <button type="button" @click="closePerson">
            ← {{ t("person.back") }}
          </button>
          <button
            v-for="r in current.rows"
            :key="r.player"
            type="button"
            :aria-pressed="r.player === personRow.player"
            @click="openPerson(r.player)"
          >
            <JobIcon :abbreviation="r.abbreviation" :size="22" />
            {{ label(r.player) }}
          </button>
        </nav>
        <div class="who">
          <JobIcon :abbreviation="personRow.abbreviation" :size="48" />
          <div>
            <h1 id="person" tabindex="-1">
              {{
                t("person.title", {
                  player: label(personRow.player),
                  job: jobOf(personRow.player),
                })
              }}
            </h1>
            <p class="sub">
              {{
                list(
                  [
                    pull && (fight?.pulls.length ?? 0) > 1
                      ? t("session.pull", { n: pull.number })
                      : "",
                    personRow.level === undefined
                      ? ""
                      : personRow.level < 100
                        ? t("person.synced", { level: personRow.level })
                        : t("person.level", { level: personRow.level }),
                    analysis?.idle?.estimateMs === undefined
                      ? ""
                      : t("person.gcdEstimate", {
                          s: (analysis.idle.estimateMs / 1000).toFixed(2),
                        }),
                  ].filter(Boolean),
                )
              }}
            </p>
          </div>
        </div>
        <dl class="tiles">
          <div>
            <dt>DPS</dt>
            <dd>
              {{ number(personRow.dps) }}
              <small>{{
                t("members.shareOf", {
                  p: (personRow.share * 100).toFixed(1),
                })
              }}</small>
            </dd>
          </div>
          <div>
            <dt>rDPS</dt>
            <dd>
              {{
                number(
                  perSecond(
                    personRow.damage - personRow.external + personRow.given,
                  ),
                )
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t("members.deaths") }}</dt>
            <dd>{{ deathCount(personRow.player) }}</dd>
          </div>
          <div>
            <dt>{{ t("members.taken") }}</dt>
            <dd>{{ number(personRow.taken) }}</dd>
          </div>
          <div v-if="personRow.healing">
            <dt>{{ t("members.healing") }}</dt>
            <dd>
              {{ number(personRow.healing) }}
              <small>{{
                t("members.overhealOf", {
                  p: percent(personRow.overheal / personRow.healing),
                })
              }}</small>
            </dd>
          </div>
          <div v-if="personUptime !== undefined" class="ring">
            <ProgressRing
              :value="personUptime"
              :label="t('members.gcd')"
              :value-text="percent(personUptime)"
              :size="44"
              :thickness="5"
              :tone="personUptime < GCD_UPTIME_WARN ? 'warn' : 'accent'"
            />
            <div>
              <dt>{{ t("members.gcd") }}</dt>
              <dd>{{ (personUptime * 100).toFixed(1) }}%</dd>
            </div>
          </div>
          <div v-if="personBurst.total > 0" class="ring">
            <ProgressRing
              :value="personBurst.hit"
              :max="personBurst.total"
              :label="t('burst.title')"
              :value-text="
                t('person.burstOf', {
                  hit: personBurst.hit,
                  total: personBurst.total,
                })
              "
              :size="44"
              :thickness="5"
              :segments="Math.min(personBurst.total, 12)"
              :tone="personBurst.hit < personBurst.total ? 'warn' : 'good'"
            />
            <div>
              <dt>{{ t("burst.title") }}</dt>
              <dd>{{ personBurst.hit }} / {{ personBurst.total }}</dd>
            </div>
          </div>
        </dl>
      </section>
      <section v-if="personRow" class="advice" aria-labelledby="advice-title">
        <h2 id="advice-title">{{ t("advice.title") }}</h2>
        <p v-if="!analysis?.advice.length" class="note">
          {{ t("advice.none") }}
        </p>
        <div v-else class="cards">
          <article
            v-for="a in analysis?.advice ?? []"
            :key="a.kind"
            class="card"
          >
            <p class="kind">
              {{ adviceKind(a) }}
              <InfoTip :label="t('advice.basisTip')">
                {{ adviceText(a).basis }}
                <template v-if="adviceText(a).uncertain">
                  {{ t("advice.uncertain") }}
                </template>
              </InfoTip>
            </p>
            <strong>{{ adviceText(a).what }}</strong>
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
          </article>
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
      <div v-if="personRow" class="panels">
        <section class="panel" aria-labelledby="rotation-title">
          <h2 id="rotation-title">
            {{ t("person.rotation") }}
            <InfoTip :label="t('person.rotationTip')">
              {{ t("idle.basis") }} {{ t("weave.basis") }}
            </InfoTip>
          </h2>
          <p v-if="!idleView" class="note">{{ t("idle.none") }}</p>
          <template v-else>
            <dl class="tiles small">
              <div>
                <dt>{{ t("idle.title") }}</dt>
                <dd>
                  {{ seconds(idleView.idleMs) }}
                  <small>{{
                    t(
                      "person.idleShare",
                      { share: idleView.share, n: idleView.missed },
                      idleView.missed,
                    )
                  }}</small>
                </dd>
              </div>
              <div>
                <dt>{{ t("weave.title") }}</dt>
                <dd>
                  {{
                    weaveView
                      ? t(
                          "person.weaveCount",
                          { n: weaveView.count },
                          weaveView.count,
                        )
                      : t("person.weaveOk")
                  }}
                </dd>
              </div>
            </dl>
            <p class="note">{{ idleView.summary }}</p>
            <table v-if="idleView.gaps.length" class="plain">
              <thead>
                <tr>
                  <th scope="col">{{ t("person.longestGaps") }}</th>
                  <th scope="col" class="num">{{ t("person.length") }}</th>
                  <th scope="col">{{ t("person.note") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="g in idleView.gaps" :key="g.offsetMs">
                  <td>
                    <button
                      type="button"
                      class="time"
                      :aria-label="
                        t('events.jump', { at: elapsed(g.offsetMs) })
                      "
                      @click="
                        review(personRow.player, {
                          fromMs: g.offsetMs - 5000,
                          toMs: g.offsetMs + g.idleMs + 5000,
                        })
                      "
                    >
                      {{ elapsed(g.offsetMs) }}
                    </button>
                  </td>
                  <td class="num">{{ seconds(g.idleMs) }}</td>
                  <td>{{ g.long ? t("person.maybeMechanic") : "—" }}</td>
                </tr>
              </tbody>
            </table>
            <template v-if="weaveView">
              <p class="note">{{ weaveView.summary }}</p>
              <ul class="note">
                <li v-for="g in weaveView.list" :key="g">{{ g }}</li>
              </ul>
            </template>
          </template>
        </section>
        <section class="panel" aria-labelledby="burst-title">
          <h2 id="burst-title">
            {{ t("burst.title") }}
            <InfoTip :label="t('person.burstTip')">{{
              t("burst.basis")
            }}</InfoTip>
          </h2>
          <p v-if="!analysis?.burst" class="note">
            {{ t("burst.synced", { level: personRow.level ?? 0 }) }}
          </p>
          <p
            v-else-if="
              !analysis.burst.statuses.length && !analysis.burst.potions.length
            "
            class="note"
          >
            {{ t("burst.none") }}
          </p>
          <template v-else>
            <ul class="burst">
              <li v-for="b in analysis.burst.statuses" :key="b.effectId">
                <span
                  class="mark"
                  :class="b.missed.length ? 'bad' : 'good'"
                  aria-hidden="true"
                  >{{
                    b.missed.length ? "✗" : "✓"
                  }}</span
                >
                <div>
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
                </div>
              </li>
              <li v-for="p in analysis.burst.potions" :key="p.fromMs">
                <span
                  class="mark"
                  :class="p.coveredMs > 0 ? 'good' : 'bad'"
                  aria-hidden="true"
                  >{{
                    p.coveredMs > 0 ? "✓" : "✗"
                  }}</span
                >
                <div>{{ potionText(p) }}</div>
              </li>
            </ul>
            <p v-if="analysis.burst.skipped" class="note">
              {{
                t(
                  "burst.skipped",
                  { n: analysis.burst.skipped },
                  analysis.burst.skipped,
                )
              }}
            </p>
          </template>
        </section>
        <section class="panel" aria-labelledby="gauge-title">
          <h2 id="gauge-title">
            {{ t("person.gaugeTitle") }}
            <InfoTip v-if="gaugeView" :label="t('person.gaugeTip')">
              {{ t("person.gaugeBasis") }} {{ t("person.gaugeNext") }}
            </InfoTip>
          </h2>
          <template v-if="gaugeView">
            <ScrollRegion
              v-if="gaugeView.rows.length"
              :label="t('person.gaugeTitle')"
            >
              <table class="plain">
                <thead>
                  <tr>
                    <th scope="col">{{ t("person.gauge") }}</th>
                    <th scope="col" class="num">{{ t("person.generated") }}</th>
                    <th scope="col" class="num">{{ t("person.spent") }}</th>
                    <th scope="col" class="num">{{ t("person.wasted") }}</th>
                    <th scope="col">{{ t("person.wasteTimes") }}</th>
                    <th scope="col">{{ t("person.note") }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr v-for="g in gaugeView.rows" :key="g.key">
                    <th scope="row">{{ g.name }}</th>
                    <td class="num">{{ g.generated }}</td>
                    <td class="num">{{ g.spent }}</td>
                    <td class="num">{{ g.wasted }}</td>
                    <td>{{ g.when }}</td>
                    <td>{{ g.note }}</td>
                  </tr>
                </tbody>
              </table>
            </ScrollRegion>
            <p v-if="gaugeView.missing" class="note">{{ gaugeView.missing }}</p>
          </template>
          <p v-else class="note">{{ t("person.noGauge") }}</p>
        </section>
        <section class="panel" aria-labelledby="cooldown-title">
          <h2 id="cooldown-title">
            {{ t("person.cooldownTitle") }}
            <InfoTip :label="t('person.cooldownTip')">
              {{ t("cooldown.basis") }} {{ t("cooldown.data") }}
              {{ t("cooldown.next") }}
            </InfoTip>
          </h2>
          <p v-if="cooldownView.length === 0" class="note">
            {{ t("cooldown.none") }}
          </p>
          <ScrollRegion v-else :label="t('cooldown.title')">
            <table class="plain">
              <thead>
                <tr>
                  <th scope="col">{{ t("person.skill") }}</th>
                  <th scope="col" class="num">{{ t("person.usedOf") }}</th>
                  <th scope="col">{{ t("person.held") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="c in cooldownView" :key="c.key">
                  <th scope="row">
                    <span class="skill">
                      <GameIcon :src="actionIcon(c.actionId)" />{{ c.name }}
                    </span>
                    <small>{{ t("person.recast", { s: c.recast }) }}</small>
                    <small v-if="c.notes">{{ c.notes }}</small>
                  </th>
                  <td class="num">{{ c.uses }} / {{ c.possible }}</td>
                  <td>
                    <span class="held">
                      <span class="hbar" aria-hidden="true">
                        <span
                          :style="{
                            width: `${Math.min(1, c.heldMs / (current.durationMs || 1)) * 100}%`,
                          }"
                        ></span>
                      </span>
                      {{ seconds(c.heldMs) }}
                    </span>
                    <small>
                      {{ t("person.longestFrom") }}
                      <button
                        type="button"
                        class="time"
                        @click="
                          review(personRow.player, {
                            fromMs: c.longest[0] - 5000,
                            toMs: c.longest[1] + 5000,
                          })
                        "
                      >
                        {{ elapsed(c.longest[0]) }}
                      </button>
                      {{ seconds(c.longest[1] - c.longest[0]) }}
                    </small>
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
          <h3>
            {{ t("person.defensiveTitle") }}
            <InfoTip :label="t('person.defensiveTip')">
              {{ t("person.defensiveBasis") }} {{ t("person.defensiveNext") }}
            </InfoTip>
          </h3>
          <p v-if="(analysis?.defensives ?? []).length === 0" class="note">
            {{ t("person.noDefensive") }}
          </p>
          <ScrollRegion v-else :label="t('person.defensiveTitle')">
            <table class="plain">
              <thead>
                <tr>
                  <th scope="col">{{ t("person.skill") }}</th>
                  <th scope="col" class="num">{{ t("person.usedOf") }}</th>
                  <th scope="col">{{ t("person.useTimes") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="d in analysis?.defensives" :key="d.actionId">
                  <th scope="row">
                    <span class="skill">
                      <GameIcon :src="actionIcon(d.actionId)" />{{
                        skillName(d.actionId, d.name)
                      }}
                    </span>
                  </th>
                  <td class="num">{{ d.uses }} / {{ d.possible ?? "—" }}</td>
                  <td>
                    {{ list(d.times.map((at) => elapsed(at))) || "—" }}
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
        </section>
        <section class="panel wide" aria-labelledby="sources-title">
          <h2 id="sources-title">{{ t("person.sources") }}</h2>
          <p v-if="!sources?.top.length" class="note">
            {{ t("person.noSkills") }}
          </p>
          <template v-else>
            <div
              class="stack"
              role="img"
              :aria-label="
                list(
                  sources.top.map(
                    (k) =>
                      `${skillName(k.actionId, k.name)} ${percent(sourceShare(k.damage))}`,
                  ),
                )
              "
            >
              <span
                v-for="(k, i) in sources.top"
                :key="`${k.pet}:${k.actionId}`"
                :style="{
                  width: `${sourceShare(k.damage) * 100}%`,
                  opacity: 1 - i * 0.14,
                }"
              ></span>
              <span
                class="rest"
                :style="{ width: `${sourceShare(sources.rest.damage) * 100}%` }"
              ></span>
            </div>
            <ul class="sources">
              <li v-for="k in sources.top" :key="`${k.pet}:${k.actionId}`">
                <GameIcon :src="k.pet ? undefined : actionIcon(k.actionId)" />
                <span class="name"
                  >{{ skillName(k.actionId, k.name)
                  }}<template v-if="k.pet">{{ t("pet") }}</template></span
                >
                <span class="value">{{
                  t(
                    "person.sourceValue",
                    { share: percent(sourceShare(k.damage)), n: k.casts },
                    k.casts,
                  )
                }}</span>
                <span class="sbar" aria-hidden="true"
                  ><span
                    :style="{
                      width: `${(k.damage / (sources.top[0]?.damage || 1)) * 100}%`,
                    }"
                  ></span></span
                >
              </li>
              <li v-if="sources.rest.count">
                <GameIcon :src="undefined" />
                <span class="name">{{
                  t(
                    "person.otherSkills",
                    { n: sources.rest.count },
                    sources.rest.count,
                  )
                }}</span>
                <span class="value">{{
                  t(
                    "person.sourceValue",
                    {
                      share: percent(sourceShare(sources.rest.damage)),
                      n: sources.rest.casts,
                    },
                    sources.rest.casts,
                  )
                }}</span>
                <span class="sbar rest" aria-hidden="true"
                  ><span
                    :style="{
                      width: `${(sources.rest.damage / (sources.top[0]?.damage || 1)) * 100}%`,
                    }"
                  ></span></span
                >
              </li>
            </ul>
          </template>
          <details v-if="personRow.skills.length">
            <summary>
              {{
                t(
                  "person.allSkills",
                  { n: personRow.skills.length },
                  personRow.skills.length,
                )
              }}
            </summary>
            <ScrollRegion :label="t('person.skillsTitle')">
              <table class="plain">
                <thead>
                  <tr>
                    <th scope="col">{{ t("person.skill") }}</th>
                    <th scope="col">{{ t("person.type") }}</th>
                    <th scope="col">{{ t("person.baseRecast") }}</th>
                    <th scope="col" class="num">{{ t("person.casts") }}</th>
                    <th scope="col" class="num">{{ t("person.damage") }}</th>
                    <th scope="col" class="num">{{ t("person.share") }}</th>
                    <th scope="col" class="num">{{ t("person.heal") }}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr
                    v-for="k in personRow.skills"
                    :key="`${k.pet}:${k.actionId}`"
                  >
                    <th scope="row">
                      <span class="skill">
                        <GameIcon
                          :src="k.pet ? undefined : actionIcon(k.actionId)"
                        />{{ skillName(k.actionId, k.name)
                        }}<template v-if="k.pet">{{ t("pet") }}</template>
                      </span>
                    </th>
                    <td>{{ kindText(k.kind) }}</td>
                    <td>{{ recastText(k) }}</td>
                    <td class="num">{{ k.casts }}</td>
                    <td class="num">{{ k.damage ? number(k.damage) : "—" }}</td>
                    <td class="num">
                      {{ k.damage ? percent(sourceShare(k.damage)) : "—" }}
                    </td>
                    <td class="num">{{ k.heal ? number(k.heal) : "—" }}</td>
                  </tr>
                </tbody>
              </table>
            </ScrollRegion>
          </details>
          <details>
            <summary>{{ t("person.statusTitle") }}</summary>
            <p v-if="personRow.effects.length === 0" class="note">
              {{ t("person.noStatus") }}
            </p>
            <ul v-else class="statuses">
              <li
                v-for="e in personRow.effects"
                :key="e.effectId"
                :class="{ party: e.party }"
              >
                <span>{{ effectName(e) }}</span>
                <span>{{ percent(e.share) }}</span>
              </li>
            </ul>
          </details>
        </section>
      </div>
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
                aria-haspopup="dialog"
                @click="showDeath(i)"
              >
                {{ t("deaths.recap") }}
              </button>
            </div>
          </li>
        </ol>
      </template>
    </div>
    <SideSheet
      :open="sheetDeath !== undefined"
      labelledby="death-title"
      @close="openDeath = undefined"
    >
      <template v-if="sheetDeath && sheetIndex !== undefined">
        <header class="sheet-head">
          <h2 id="death-title">{{ t("deaths.recap") }}</h2>
          <InfoTip :label="t('deaths.recapTip')">{{
            t("deaths.recapNote")
          }}</InfoTip>
          <span class="count">{{
            t("deaths.position", {
              i: sheetIndex + 1,
              n: current.deaths.length,
            })
          }}</span>
          <span class="grow"></span>
          <button
            type="button"
            class="icon"
            :aria-label="t('deaths.prev')"
            :disabled="sheetIndex === 0"
            @click="showDeath(sheetIndex - 1)"
          >
            ‹
          </button>
          <button
            type="button"
            class="icon"
            :aria-label="t('deaths.next')"
            :disabled="sheetIndex + 1 >= current.deaths.length"
            @click="showDeath(sheetIndex + 1)"
          >
            ›
          </button>
          <button
            type="button"
            class="icon"
            :aria-label="t('deaths.close')"
            @click="openDeath = undefined"
          >
            ✕
          </button>
        </header>
        <div class="who">
          <JobIcon
            :abbreviation="
              current.rows.find((r) => r.player === sheetDeath?.player)
                ?.abbreviation ?? 'unknown'
            "
            :size="40"
          />
          <div>
            <strong>{{
              t("deaths.who", {
                player: label(sheetDeath.player),
                at: elapsed(sheetDeath.offsetMs),
              })
            }}</strong>
            <p class="note">
              {{ reviveText(sheetIndex) ?? t("deaths.noRevive") }}
              <template v-if="sheetDeath.afterEnd">
                · {{ t("deaths.afterEnd") }}
              </template>
            </p>
          </div>
        </div>
        <div v-if="sheetBlow" class="blow">
          <span class="kind">{{ t("deaths.lastBlow") }}</span>
          <strong
            >{{ recapName(sheetBlow) }}
            {{ number(sheetBlow.damage) }}</strong
          >
          <span class="note">{{
            t("deaths.blowFrom", {
              source: sourceText(sheetBlow.source),
              hp: hpText(sheetBlow),
            })
          }}</span>
        </div>
        <p v-if="deathStatusText(sheetDeath)" class="note">
          {{ deathStatusText(sheetDeath) }}
        </p>
        <h3>{{ t("deaths.window") }}</h3>
        <p v-if="sheetDeath.recap.length === 0" class="note">
          {{ t("deaths.noRecap") }}
        </p>
        <template v-else>
          <figure v-if="sheetSteps.length" class="hpchart">
            <svg role="img" viewBox="0 0 1000 100" preserveAspectRatio="none">
              <title>
                {{
                  t("deaths.chart", {
                    hp: percent(sheetSteps.at(-2)?.[1] ?? 0),
                  })
                }}
              </title>
              <polyline
                :points="
                  sheetSteps
                    .map(([x, y]) => `${x * 1000},${100 - y * 100}`)
                    .join(' ')
                "
              />
            </svg>
            <figcaption>
              <span>{{ t("deaths.chartStart", { s: RECAP_MS / 1000 }) }}</span>
              <span>HP</span>
              <span>{{ t("deaths.chartEnd") }}</span>
            </figcaption>
          </figure>
          <ScrollRegion :label="t('deaths.window')">
            <table class="recap">
              <thead>
                <tr>
                  <th scope="col" class="num">{{ t("deaths.offset") }}</th>
                  <th scope="col">{{ t("deaths.skill") }}</th>
                  <th scope="col" class="num">{{ t("deaths.value") }}</th>
                  <th scope="col">{{ t("deaths.hp") }}</th>
                </tr>
              </thead>
              <tbody>
                <tr
                  v-for="(e, j) in sheetDeath.recap"
                  :key="j"
                  :class="{ lethal: lethal(e) }"
                >
                  <td class="num">{{ (e.offsetMs / 1000).toFixed(1) }}</td>
                  <td>
                    {{ recapName(e) }}
                    <small>{{ sourceText(e.source) }}</small>
                  </td>
                  <td class="num">
                    <span v-if="e.damage > 0" class="damage"
                      >−{{ number(e.damage) }}</span
                    >
                    <span v-if="e.heal > 0" class="heal"
                      >+{{ number(e.heal) }}</span
                    >
                    <span v-if="lethal(e)" class="chip bad">≥ HP</span>
                  </td>
                  <td>
                    <span v-if="e.hp !== undefined && e.maxHp" class="lowest">
                      <span class="hpbar" aria-hidden="true">
                        <span
                          :class="{ low: e.hp / e.maxHp < 0.3 }"
                          :style="{
                            width: `${Math.min(1, e.hp / e.maxHp) * 100}%`,
                          }"
                        ></span>
                      </span>
                      {{ percent(e.hp / e.maxHp) }}
                    </span>
                    <template v-else>{{ hpText(e) }}</template>
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
        </template>
        <p>
          <button type="button" @click="reviewDeath(sheetDeath)">
            {{
              t("advice.review", {
                from: elapsed(Math.max(0, sheetDeath.offsetMs - RECAP_MS)),
                to: elapsed(sheetDeath.offsetMs + 2000),
              })
            }}
          </button>
        </p>
      </template>
    </SideSheet>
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
.person-head {
  display: grid;
  gap: 16px;
}
.member-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.member-nav button {
  gap: 6px;
  min-height: 32px;
  padding: 3px 12px 3px 4px;
  border-radius: 999px;
  font-size: 13px;
}
.member-nav button:first-child {
  padding-inline-start: 12px;
}
.member-nav button[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--soft);
  font-weight: 600;
}
.who {
  display: flex;
  align-items: center;
  gap: 14px;
}
.who h1 {
  margin: 0;
  font: 700 clamp(22px, 4vw, 30px) / 1.2 var(--display);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 128px), 1fr));
  gap: 10px;
  margin: 0;
}
.tiles > div {
  display: grid;
  align-content: start;
  padding: 10px 14px;
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
  background: var(--panel);
}
.tiles > div.ring {
  display: flex;
  grid-column: span 2;
  align-items: center;
  gap: 10px;
}
.tiles dt {
  color: var(--muted);
  font-size: 12px;
}
.tiles dd {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.tiles.small dd {
  font-size: 18px;
}
.tiles small,
.plain small {
  display: block;
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
.advice,
.panel {
  display: grid;
  align-content: start;
  gap: 10px;
}
.advice h2,
.panel h2,
.panel h3 {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  font: 600 16px / 1.3 var(--display);
}
.panel h3 {
  font-size: 14px;
}
.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 12px;
}
.card {
  display: grid;
  align-content: start;
  gap: 6px;
  padding: 12px 14px;
  border: var(--bw) solid var(--hair);
  border-inline-start: 4px solid var(--warn);
  border-radius: var(--r);
  background: var(--panel);
  font-size: 14px;
}
.card p {
  margin: 0;
  color: var(--muted);
}
.card .kind {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}
.card .actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 4px;
}
.card .actions button {
  min-height: 32px;
  font-size: 13px;
}
.panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr));
  gap: 16px;
}
.panel {
  padding: 16px;
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
  background: var(--panel);
}
.panel.wide {
  grid-column: 1 / -1;
}
.panel :deep(.scroll) {
  border: 0;
}
.plain {
  width: 100%;
  font-size: 14px;
}
.plain th,
.plain td {
  padding: 6px 8px;
  border-top: 1px solid var(--hair);
  text-align: start;
  font-weight: 400;
  vertical-align: top;
}
.plain .num {
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.skill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.held {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.stack {
  display: flex;
  height: 14px;
  border-radius: 4px;
  overflow: hidden;
  background: var(--hair);
}
.stack span {
  background: var(--dps);
  border-inline-end: 1px solid var(--panel);
}
.stack span.rest {
  background: var(--muted);
  opacity: 0.5;
}
.hbar,
.sbar {
  display: inline-block;
  width: 72px;
  height: 6px;
  border-radius: 3px;
  background: var(--hair);
  overflow: hidden;
}
.hbar span,
.sbar span {
  display: block;
  height: 100%;
  background: var(--warn);
}
.sbar span {
  background: var(--dps);
}
.sbar.rest span {
  background: var(--muted);
}
ul.burst {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
ul.burst li {
  display: flex;
  gap: 8px;
}
.mark {
  flex: none;
  font-weight: 700;
}
.mark.good {
  color: var(--good);
}
.mark.bad {
  color: var(--bad);
}
ul.sources {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 8px 24px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
ul.sources li {
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 2px 8px;
}
ul.sources .value {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
ul.sources .sbar {
  grid-column: 2 / -1;
  width: 100%;
  height: 4px;
}
details summary {
  cursor: pointer;
  color: var(--accent);
  font-size: 14px;
  font-weight: 600;
}
details[open] summary {
  margin-bottom: 8px;
}
ul.statuses {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 4px 24px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
ul.statuses li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
ul.statuses li.party {
  font-weight: 600;
}

.sheet-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.sheet-head h2 {
  margin: 0;
  white-space: nowrap;
  font-size: 20px;
}
.sheet-head .count {
  color: var(--muted);
  white-space: nowrap;
  font-size: 13px;
}
.sheet-head .grow {
  flex: 1;
}
.sheet-head .icon {
  min-width: 36px;
  min-height: 36px;
  padding: 0;
}
.blow {
  display: grid;
  gap: 4px;
  padding: 12px 14px;
  border: var(--bw) solid var(--hair);
  border-inline-start: 4px solid var(--bad);
  border-radius: var(--r);
  background: var(--panel);
}
.blow .kind {
  color: var(--bad);
  font-size: 12px;
  font-weight: 600;
}
.hpchart {
  margin: 0;
}
.hpchart svg {
  display: block;
  width: 100%;
  height: 96px;
  border-bottom: 1px solid var(--line);
  background: var(--panel);
}
.hpchart polyline {
  fill: none;
  stroke: var(--good);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.hpchart figcaption {
  display: flex;
  justify-content: space-between;
  color: var(--muted);
  font-size: 12px;
}
.recap small {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.recap {
  width: 100%;
  font-size: 13px;
}
.recap td,
.recap th {
  padding: 8px 10px;
  border-top: 1px solid var(--hair);
  text-align: start;
  vertical-align: middle;
}
.recap thead th {
  border-top: 0;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.recap .num {
  text-align: end;
  font-variant-numeric: tabular-nums;
}
.recap .damage {
  color: var(--bad);
}
.recap .heal {
  color: var(--accent);
}
.recap .chip {
  margin-inline-start: 4px;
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
.deaths,
.events {
  color: var(--muted);
  font-size: 14px;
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
.plain thead th {
  border-top: 0;
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
</style>
