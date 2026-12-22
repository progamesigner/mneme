<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import { personalAnalysis } from "../personal";
import type { EnemyCast, ReviveReport, WindowReport } from "../report";
import { roleOf } from "../roles";
import {
  binSeries,
  clock,
  cursorInfo,
  mergeCasts,
  place,
  timelineGaps,
  windowPhases,
} from "../timeline";
import FilterChips from "../ui/FilterChips.vue";
import GameIcon from "../ui/GameIcon.vue";
import InfoTip from "../ui/InfoTip.vue";
import TimelineFrame from "./TimelineFrame.vue";

// The pull on one time axis: DPS and boss HP, phases, enemy casts, raidwides, deaths and party buffs, for the team
// or only the members chosen; with person set, that member's casts, statuses and gauges below.
const props = defineProps<{
  window: WindowReport;
  label: (player: number) => string;
  person?: number | undefined;
}>();
const range = defineModel<[number, number] | undefined>("range", {
  required: true,
});
const emit = defineEmits<{ death: [index: number] }>();
defineSlots<{ tools?: () => unknown }>();
const { t } = useI18n();
const { number, list, skillName, npcName, percent, jobName } = useFormat();

// The members the team lanes are limited to, as strings for the chips; none means the whole team.
const only = ref<string[]>([]);
const cursor = ref<number>();
watch(
  () => props.window.windowId,
  () => {
    only.value = [];
    cursor.value = undefined;
  },
);
// "team", one player (the person shown), or the chosen members.
const who = computed<number | "team" | readonly number[]>(() =>
  props.person !== undefined
    ? props.person
    : only.value.length
      ? only.value.map(Number)
      : "team",
);
const shows = (player: number) => {
  const w = who.value;
  return (
    w === "team" || (typeof w === "number" ? w === player : w.includes(player))
  );
};
const frame = ref<InstanceType<typeof TimelineFrame>>();
// A moment (or a stretch shorter than this) is selected with this much time around it, so there is a range to read.
const MIN_FOCUS_MS = 10000;
defineExpose({
  // Selects [fromMs, toMs], the same stretch the control that asked shows, and marks it.
  focus(fromMs: number, toMs: number) {
    const pad = Math.max(0, MIN_FOCUS_MS - (toMs - fromMs)) / 2;
    cursor.value = Math.max(0, fromMs);
    range.value = [Math.max(0, fromMs - pad), Math.min(span.value, toMs + pad)];
    frame.value?.mark();
  },
});

// An enemy cast as source and action, joined by the locale's colon.
const castName = (
  c: Pick<EnemyCast, "source" | "owner" | "actionId" | "action">,
) =>
  `${npcName(c.source, c.owner)}${t("nameColon")}${skillName(c.actionId, c.action)}`;
// Bars are capped so a long fight stays readable at 320 px.
const MAX_BARS = 150;
const W = 1000;
const H = 100;

const span = computed(() => {
  const s = props.window.series;
  return props.window.durationMs ?? (s ? s.total.length * s.bucketMs : 0);
});
// Position and width along the axis as CSS percentages; a death after the end sits at the right edge.
const left = (offsetMs: number) => place(offsetMs, span.value);
const width = (from: number, to: number) =>
  `${Math.max(0, ((Math.min(to, span.value) - from) / span.value) * 100)}%`;
// Damage per series bucket of whoever the lanes show, summed over the chosen members.
const buckets = computed(() => {
  const s = props.window.series;
  if (!s) return [];
  const w = who.value;
  if (w === "team") return s.total;
  const mine = s.players.filter((p) =>
    typeof w === "number" ? p.player === w : w.includes(p.player),
  );
  return s.total.map((_, i) =>
    mine.reduce((sum, p) => sum + (p.buckets[i] ?? 0), 0),
  );
});
const chart = computed(() => {
  const s = props.window.series;
  if (s === undefined || span.value <= 0) return undefined;
  const { binMs, dps } = binSeries(
    buckets.value,
    s.bucketMs,
    span.value,
    MAX_BARS,
  );
  const max = Math.max(1, ...dps);
  const bars = dps.map((v, i) => {
    const from = i * binMs;
    const to = Math.min(span.value, from + binMs);
    return {
      x: (from / span.value) * W,
      width: Math.max(0, ((to - from) / span.value) * W - 1),
      height: (v / max) * H,
    };
  });
  return { binMs, max, bars };
});
// The main target's HP share at the end of each second, as a polyline over the bars.
const hpLine = computed(() => {
  const p = props.window.progress;
  if (!p?.curve || span.value <= 0) return undefined;
  const step = props.window.series?.bucketMs ?? 1000;
  const points = [`0,${H - H * ((p.curve[0] ?? p.maxHp) / p.maxHp)}`];
  p.curve.forEach((hp, i) => {
    const x = (Math.min(span.value, (i + 1) * step) / span.value) * W;
    points.push(`${x},${H - H * Math.min(1, hp / p.maxHp)}`);
  });
  return points.join(" ");
});
// Enemy cast bars in sub-lanes: each goes to the first one free at its start; past MAX_LANES they share the last.
const MAX_LANES = 4;
const casts = computed(() => {
  const ends: number[] = [];
  const bars = mergeCasts(props.window.enemyCasts).map((c) => {
    const to = c.offsetMs + Math.max(c.castMs ?? 0, 0);
    let lane = ends.findIndex((end) => end <= c.offsetMs);
    if (lane < 0)
      lane = ends.length < MAX_LANES ? ends.push(0) - 1 : MAX_LANES - 1;
    // A bar keeps its lane at least 1% of the span, so instant casts stay visible.
    ends[lane] = Math.max(to, c.offsetMs + span.value / 100);
    return {
      lane,
      left: left(c.offsetMs),
      width: `${Math.max(0.4, ((to - c.offsetMs) / span.value) * 100)}%`,
      title: `${clock(c.offsetMs)} ${castName(c)}${
        c.castMs
          ? t("timeline.castTime", { s: (c.castMs / 1000).toFixed(1) })
          : ""
      }${c.count > 1 ? ` ×${c.count}` : ""}`,
    };
  });
  return { bars, lanes: ends.length };
});
// Phases split at downtime; drawn only when there is downtime to show.
const phases = computed(() =>
  props.window.downtime.length ? windowPhases(props.window) : [],
);
// Deaths and revives; a player's view shows only that player's.
const shownDeaths = computed(() =>
  props.window.deaths
    .map((d, index) => ({ ...d, index }))
    .filter((d) => shows(d.player)),
);
const shownRevives = computed(() =>
  props.window.revives.filter((r) => shows(r.player)),
);
const reviveText = (r: ReviveReport) =>
  t("timeline.revive", {
    player: props.label(r.player),
    at: clock(r.offsetMs),
  }) +
  (r.raiser === undefined || r.raiseOffsetMs === undefined
    ? t("timeline.reviveNone")
    : t("timeline.reviveBy", {
        raiser: props.label(r.raiser),
        at: clock(r.raiseOffsetMs),
      }));

// What is under the cursor, for the hover card and the slider's spoken value.
const dpsLabel = computed(() =>
  who.value === "team" ? t("timeline.teamDps") : "DPS",
);
const info = computed(() => {
  const at = cursor.value;
  if (at === undefined) return undefined;
  const i = cursorInfo(
    props.window,
    props.person === undefined ? "team" : props.person,
    at,
  );
  const step = props.window.series?.bucketMs ?? 1000;
  const near = (ms: number) => Math.abs(ms - at) <= 1500;
  return {
    at: clock(at),
    dps: number(((buckets.value[i.bucket] ?? 0) * 1000) / step),
    hp: i.hpShare === undefined ? undefined : percent(i.hpShare),
    deaths: shownDeaths.value
      .filter((d) => near(d.offsetMs))
      .map((d) => props.label(d.player)),
    casting: i.casting.map(castName),
    buffs: i.buffs,
    last: i.last
      ? t("timeline.cursorLast", {
          name: skillName(i.last.actionId, i.last.name),
          at: clock(i.last.offsetMs),
        })
      : undefined,
  };
});
const infoText = computed(() => {
  const i = info.value;
  if (!i) return t("timeline.noCursor");
  return [
    i.at,
    `${dpsLabel.value} ${i.dps}`,
    i.hp && `${t("timeline.bossHp")} ${i.hp}`,
    i.deaths.length && t("timeline.tipDeaths", { list: list(i.deaths) }),
    i.casting.length && t("timeline.cursorCasting", { list: list(i.casting) }),
    i.buffs.length && t("timeline.cursorBuffs", { list: list(i.buffs) }),
    i.last,
  ]
    .filter(Boolean)
    .join(t("partSep"));
});
// The members to limit the team lanes to, in the table's job order.
const whoOptions = computed(() =>
  props.window.rows.map((r) => ({
    key: String(r.player),
    label: props.label(r.player),
    role: roleOf(r.abbreviation),
    detail: `${t("partSep")}${jobName(r.abbreviation)}`,
  })),
);

// The chosen player's casts: one row of all GCDs, then one row per skill (GCDs, abilities, others; most cast
// first within each); rows past MAX_SKILLS are counted, not drawn.
const MAX_SKILLS = 14;
const KIND_ORDER = { gcd: 0, ogcd: 1, other: 2 } as const;
const track = computed(() => {
  if (props.person === undefined) return undefined;
  const mine = personalAnalysis(props.window, props.person);
  if (mine === undefined) return undefined;
  const skills = [...mine.row.skills].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.casts - a.casts ||
      a.actionId - b.actionId,
  );
  const gcds = skills.filter((k) => k.kind === "gcd");
  const all = gcds.flatMap((k) => k.times);
  // Idle gaps of at least GAP_LIST_MS and GCDs with too many abilities, drawn on the all-GCD row.
  const idle = (mine.idle?.gaps ?? []).map((g) => ({
    left: left(g.offsetMs),
    width: width(g.offsetMs, g.offsetMs + g.idleMs),
    title:
      t("timeline.idleTitle", {
        at: clock(g.offsetMs),
        s: (g.idleMs / 1000).toFixed(1),
      }) + (g.long ? t("timeline.idleLong") : ""),
  }));
  const weaves = mine.weaves.map((w) => ({
    left: left(w.fromMs),
    width: width(w.fromMs, w.toMs),
    title:
      t(
        "timeline.weaveTitle",
        {
          at: clock(w.fromMs),
          weaves: w.weaves,
          allowed: w.allowed,
          s: (w.delayMs / 1000).toFixed(1),
        },
        w.weaves,
      ) + (w.long ? t("timeline.weaveLong") : ""),
  }));
  // Stretches where a cooldown sat ready; every action of a shared group shows the group's.
  const held = new Map(
    mine.cooldowns.flatMap((u) => {
      const spans = u.held.map(([a, b]) => ({
        left: left(a),
        width: width(a, b),
        title: t("timeline.heldTitle", { from: clock(a), to: clock(b) }),
      }));
      return u.actionIds.map((id) => [id, spans] as const);
    }),
  );
  return {
    rows: [
      ...(gcds.length > 1
        ? [
            {
              key: "all-gcd",
              icon: undefined,
              name: t("timeline.allGcd"),
              type: "gcd",
              casts: all.length,
              held: [],
              idle,
              weaves,
              ticks: all.map(left),
            },
          ]
        : []),
      ...skills.slice(0, MAX_SKILLS).map((k) => ({
        key: `${k.pet}:${k.actionId}`,
        icon: k.pet ? undefined : actionIcon(k.actionId),
        name: skillName(k.actionId, k.name) + (k.pet ? t("pet") : ""),
        type: k.kind,
        casts: k.casts,
        held: k.pet ? [] : (held.get(k.actionId) ?? []),
        idle: [],
        weaves: [],
        ticks: k.times.map(left),
      })),
    ],
    hidden: skills.length - MAX_SKILLS,
    statuses: mine.statuses,
  };
});
// The chosen player's rebuilt job gauges: a step line per counter gauge (viewBox 1000 x 10), waste marks,
// and for a timer gauge the stretches where it had run out.
const gaugeAmount = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1));
const gauges = computed(() => {
  if (props.person === undefined || span.value <= 0) return undefined;
  const g = personalAnalysis(props.window, props.person)?.gauges;
  if (!g) return undefined;
  const x = (at: number) =>
    (Math.min(span.value, Math.max(0, at)) / span.value) * 1000;
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level }),
    rows: g.tracks.map((track) => {
      const y = (v: number) => 10 - (v / track.max) * 10;
      const [first, ...rest] = track.steps;
      const unit = track.timer ? t("timeline.secondUnit") : "";
      const amount = (n: number) =>
        gaugeAmount(track.timer ? Math.round(n / 1000) : n);
      const name = t(`gauge.${track.key}`);
      return {
        key: track.key,
        name,
        timer: track.timer,
        d: track.timer
          ? ""
          : `M0 ${y(first?.[1] ?? 0)}${rest.map(([at, v]) => ` H${x(at)} V${y(v)}`).join("")} H1000`,
        title:
          t("timeline.gaugeGenerated", {
            name,
            n: amount(track.generated),
            unit,
          }) +
          (track.timer ? "" : t("timeline.gaugeSpent", { n: track.spent })) +
          t("timeline.gaugeWastedPart", { n: amount(track.wasted), unit }) +
          (track.shortfall > 0
            ? t("timeline.gaugeShortfall", { n: track.shortfall })
            : ""),
        wastes: track.wastes.map(([at, n]) => ({
          left: left(at),
          title: `${clock(at)} ${t("timeline.gaugeWasted", { n: amount(n), unit })}`,
        })),
        down: track.down.map(([a, b]) => ({
          left: left(a),
          width: width(a, b),
          title: t("timeline.gaugeDown", {
            from: clock(a),
            to: clock(b),
            name,
          }),
        })),
      };
    }),
  };
});
// Rows left out and why (timelineGaps), plus the gauge rows for a job without rules; listed in the tip.
const gaps = computed(() => {
  const player = props.person;
  const keys = timelineGaps(props.window, player).map((k) => t(`gap.${k}`));
  if (player !== undefined && !gauges.value) keys.push(t("timeline.noGauge"));
  return keys;
});
const plotTitle = computed(() =>
  t("timeline.plotTitle", {
    who:
      props.person !== undefined
        ? props.label(props.person)
        : only.value.length
          ? list(only.value.map((p) => props.label(Number(p))))
          : t("timeline.team"),
  }),
);
</script>

<template>
  <TimelineFrame
    v-if="chart"
    ref="frame"
    v-model:range="range"
    v-model:cursor="cursor"
    :span-ms="span"
    :value-text="infoText"
    :tip="t('timeline.tip')"
  >
    <template #tip>
      {{
        t("timeline.legend", {
          s: chart.binMs / 1000,
          max: number(chart.max),
        })
      }}
      <template v-if="hpLine">{{ t("timeline.legendHp") }}</template>
      <br>{{ t("timeline.keys") }}
      <br>{{ t("timeline.touch") }}
      <template v-if="gaps.length">
        <br>{{ t("timeline.gaps", { list: gaps.join(t("partSep")) }) }}
      </template>
    </template>
    <template #tools><slot name="tools" /></template>
    <template v-if="person === undefined && window.rows.length > 1" #above>
      <div class="who">
        <span class="who-label" aria-hidden="true">{{
          t("timeline.onlyWho")
        }}</span>
        <FilterChips
          v-model="only"
          :options="whoOptions"
          :label="t('timeline.onlyWho')"
        />
      </div>
    </template>
    <span class="label">{{
      who === "team" ? t("timeline.lane.dps") : "DPS"
    }}</span>
    <div class="cell plot">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
        <title>{{ plotTitle }}</title>
        <rect
          v-for="(bar, i) in chart.bars"
          :key="i"
          :x="bar.x"
          :y="H - bar.height"
          :width="bar.width"
          :height="bar.height"
        />
        <polyline v-if="hpLine" class="hp" :points="hpLine" />
      </svg>
    </div>

    <template v-if="phases.length">
      <span class="label">{{ t("timeline.lane.phases") }}</span>
      <div class="cell phases" aria-hidden="true">
        <b
          v-for="([ from, to ], i) in phases"
          :key="`p${i}`"
          :style="{ left: left(from), width: width(from, to) }"
          >P{{ i + 1 }}</b
        >
        <i
          v-for="([ from, to ], i) in window.downtime"
          :key="`d${i}`"
          :style="{ left: left(from), width: width(from, to) }"
          :title="
            t('timeline.downtimeTitle', { from: clock(from), to: clock(to) })
          "
        ></i>
      </div>
    </template>

    <template v-if="casts.lanes">
      <span class="label">{{ t("timeline.lane.casts") }}</span>
      <div
        class="cell casts"
        :style="{ height: `${casts.lanes * 10 + 4}px` }"
        aria-hidden="true"
      >
        <b
          v-for="(c, i) in casts.bars"
          :key="i"
          :style="{
            left: c.left,
            width: c.width,
            top: `${c.lane * 10 + 2}px`,
          }"
          :title="c.title"
        ></b>
      </div>
    </template>

    <template v-if="person === undefined && window.raidwides.length">
      <span class="label">{{ t("timeline.lane.raidwides") }}</span>
      <div class="cell marks" aria-hidden="true">
        <i
          v-for="(r, i) in window.raidwides"
          :key="i"
          class="raidwide"
          :class="{ bare: r.unmitigated }"
          :style="{ left: left(r.offsetMs) }"
          :title="`${clock(r.offsetMs)} ${skillName(r.actionId, r.action)}`"
        ></i>
      </div>
    </template>

    <template v-if="shownDeaths.length || shownRevives.length">
      <span class="label">{{ t("timeline.lane.deaths") }}</span>
      <div class="cell marks">
        <button
          v-for="d in shownDeaths"
          :key="d.index"
          type="button"
          class="death"
          :style="{ left: left(d.offsetMs) }"
          :aria-label="
            t('timeline.deathMarker', {
              player: label(d.player),
              at: clock(d.offsetMs),
            })
          "
          :title="
            t('timeline.deathTitle', {
              player: label(d.player),
              at: clock(d.offsetMs),
            })
          "
          @click="emit('death', d.index)"
        ></button>
        <i
          v-for="(r, i) in shownRevives"
          :key="`r${i}`"
          class="revive"
          :style="{ left: left(r.offsetMs) }"
          :title="reviveText(r)"
          aria-hidden="true"
        ></i>
      </div>
    </template>

    <template v-for="b in window.buffBands" :key="b.name">
      <span class="label" :title="b.name">{{ b.name }}</span>
      <div class="cell bars" aria-hidden="true">
        <b
          v-for="([ from, to ], i) in b.spans"
          :key="i"
          class="buff"
          :style="{ left: left(from), width: width(from, to) }"
          :title="`${b.name} ${clock(from)}–${clock(to)}`"
        ></b>
      </div>
    </template>

    <template v-if="track">
      <span class="group">
        {{ t("timeline.lane.castsOf", { player: label(person as number) }) }}
        <InfoTip :label="t('timeline.castsTip')">{{
          t("timeline.castsNote")
        }}</InfoTip>
      </span>
      <template v-for="r in track.rows" :key="r.key">
        <span class="label skill" :title="`${r.name} · ${r.casts}`"
          ><GameIcon :src="r.icon" :name="r.name" :size="14" /><span>{{
            r.name
          }}</span></span
        >
        <div class="cell bars ticks" :class="r.type" aria-hidden="true">
          <b
            v-for="(g, i) in r.idle"
            :key="`idle${i}`"
            class="idle"
            :style="{ left: g.left, width: g.width }"
            :title="g.title"
          ></b>
          <b
            v-for="(w, i) in r.weaves"
            :key="`weave${i}`"
            class="weave"
            :style="{ left: w.left, width: w.width }"
            :title="w.title"
          ></b>
          <b
            v-for="(h, i) in r.held"
            :key="`held${i}`"
            class="held"
            :style="{ left: h.left, width: h.width }"
            :title="h.title"
          ></b>
          <i v-for="(x, i) in r.ticks" :key="i" :style="{ left: x }"></i>
        </div>
      </template>
      <p v-if="track.hidden > 0" class="more">
        {{ t("timeline.hiddenSkills", { n: track.hidden }, track.hidden) }}
      </p>
      <template v-if="track.statuses.list.length">
        <span class="group">
          {{
            t("timeline.lane.statusesOf", { player: label(person as number) })
          }}
          <InfoTip :label="t('timeline.statusesTip')">{{
            t("timeline.statusesNote")
          }}</InfoTip>
        </span>
        <template v-for="st in track.statuses.list" :key="st.effectId">
          <span
            class="label"
            :title="
              t('timeline.statusShare', {
                name: st.name,
                share: Math.round(st.share * 100),
              })
            "
            >{{
              st.name || t("noName")
            }}</span
          >
          <div class="cell bars" aria-hidden="true">
            <b
              v-for="([ from, to ], i) in st.spans"
              :key="i"
              :class="st.mitigation ? 'guard' : 'self'"
              :style="{ left: left(from), width: width(from, to) }"
              :title="`${st.name} ${clock(from)}–${clock(to)}`"
            ></b>
          </div>
        </template>
        <p v-if="track.statuses.hidden > 0" class="more">
          {{
            t(
              "timeline.hiddenStatuses",
              { n: track.statuses.hidden },
              track.statuses.hidden,
            )
          }}
        </p>
      </template>
      <template v-if="gauges?.rows.length">
        <span class="group">
          {{ t("timeline.lane.gaugesOf", { player: label(person as number) }) }}
          <InfoTip :label="t('timeline.gaugesTip')">{{
            t("timeline.gaugesNote")
          }}</InfoTip>
        </span>
        <template v-for="g in gauges.rows" :key="g.key">
          <span class="label" :title="g.title">{{ g.name }}</span>
          <div class="cell bars gauge" aria-hidden="true">
            <svg
              v-if="!g.timer"
              aria-hidden="true"
              viewBox="0 0 1000 10"
              preserveAspectRatio="none"
            >
              <path :d="g.d" />
            </svg>
            <b
              v-for="(d, i) in g.down"
              :key="`down${i}`"
              class="down"
              :style="{ left: d.left, width: d.width }"
              :title="d.title"
            ></b>
            <i
              v-for="(w, i) in g.wastes"
              :key="i"
              class="waste"
              :style="{ left: w.left }"
              :title="w.title"
            ></i>
          </div>
        </template>
      </template>
    </template>

    <template #hover>
      <template v-if="info">
        <b class="at">{{ info.at }}</b>
        <dl>
          <dt>{{ dpsLabel }}</dt>
          <dd>{{ info.dps }}</dd>
          <template v-if="info.hp">
            <dt>{{ t("timeline.bossHp") }}</dt>
            <dd>{{ info.hp }}</dd>
          </template>
        </dl>
        <p v-if="info.deaths.length" class="dead">
          {{ t("timeline.tipDeaths", { list: list(info.deaths) }) }}
        </p>
        <p v-for="c in info.casting" :key="c" class="cast">{{ c }}</p>
        <p v-if="info.buffs.length" class="buffs">{{ list(info.buffs) }}</p>
        <p v-if="info.last" class="last">{{ info.last }}</p>
      </template>
    </template>
  </TimelineFrame>
</template>

<style scoped>
.who {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}
.who-label {
  color: var(--muted);
  font-size: 13px;
}
.label.skill {
  display: flex;
  align-items: center;
  gap: 4px;
}
.label.skill span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.group,
.more {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 8px 0 0;
  padding-top: 8px;
  border-top: 1px solid var(--hair);
  font-size: 12px;
  font-weight: 600;
}
.more {
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--muted);
  font-weight: 400;
}
.cell {
  position: relative;
  height: 14px;
  cursor: crosshair;
}
.cell b,
.cell i {
  position: absolute;
}
.plot {
  height: 150px;
  border-bottom: 1px solid var(--line);
}
.plot svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.plot rect {
  fill: var(--accent);
  opacity: 0.55;
}
.plot .hp {
  fill: none;
  stroke: var(--text);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.phases {
  height: 20px;
}
.phases b {
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  padding-inline-start: 6px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--raise);
  font-size: 12px;
  line-height: 18px;
}
.phases i {
  top: 0;
  bottom: 0;
  background: repeating-linear-gradient(
    -45deg,
    var(--hair) 0 3px,
    transparent 3px 6px
  );
}
.casts b {
  height: 8px;
  border-radius: 2px;
  background: var(--muted);
  opacity: 0.8;
}
.marks {
  height: 16px;
}
.raidwide,
.revive {
  top: 2px;
  width: 10px;
  height: 10px;
  translate: -50% 0;
  rotate: 45deg;
  background: var(--muted);
}
/* Hollow when mitigated, filled when not, as EventMark draws them in the lists. */
.raidwide {
  box-sizing: border-box;
  border: 2px solid var(--muted);
  background: none;
}
.raidwide.bare {
  border-color: var(--bad);
  background: var(--bad);
}
.revive {
  background: var(--good);
}
.death {
  position: absolute;
  top: 1px;
  width: 14px;
  min-width: 0;
  height: 14px;
  min-height: 0;
  padding: 0;
  border: 0;
  translate: -50% 0;
  border-radius: 50%;
  background: var(--bad);
}
.death:hover,
.death:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 1px;
}
/* A larger hit area than the dot, for touch. */
.death::before {
  content: "";
  position: absolute;
  inset: -8px;
}
.bars b {
  top: 2px;
  height: 10px;
  border-radius: 2px;
}
.buff {
  background: var(--gold);
  opacity: 0.7;
}
.guard {
  background: var(--guard);
  opacity: 0.6;
}
.self {
  background: var(--self);
  opacity: 0.45;
}
.ticks {
  border-bottom: 1px solid var(--hair);
}
.ticks i {
  top: 1px;
  width: 2px;
  height: 12px;
  margin-inline-start: -1px;
  background: var(--accent);
}
.ticks.ogcd i {
  background: var(--weave);
}
.ticks.other i {
  background: var(--muted);
}
.ticks b.idle {
  background: var(--bad);
  opacity: 0.35;
}
.ticks b.weave {
  top: 12px;
  height: 2px;
  background: var(--weave);
}
.ticks b.held {
  background: var(--hold);
  opacity: 0.45;
}
.gauge svg {
  position: absolute;
  inset: 1px 0;
  width: 100%;
  height: 12px;
  overflow: visible;
}
.gauge path {
  fill: none;
  stroke: var(--gauge);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.gauge b.down {
  background: var(--alert);
  opacity: 0.45;
}
.gauge i.waste {
  top: 2px;
  width: 6px;
  height: 6px;
  margin-inline-start: -3px;
  border-radius: 50%;
  background: var(--alert);
}
.hover p {
  margin: 0;
}
.at {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.hover dl {
  display: grid;
  grid-template-columns: auto auto;
  gap: 2px 12px;
  margin: 0;
}
.hover dt {
  color: var(--muted);
}
.hover dd {
  margin: 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: end;
}
.dead {
  color: var(--bad);
  font-weight: 600;
}
.cast::before {
  content: "◆ ";
  color: var(--muted);
}
.buffs {
  color: var(--gold);
}
.last {
  color: var(--muted);
}
/* A member's rank change since the last settled range; with motion its tint fades in once. */
@container (width < 520px) {
  .plot {
    height: 110px;
  }
}
</style>
