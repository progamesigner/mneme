<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { mergeSpans } from "../cooldowns";
import { useFormat } from "../format";
import { isWipe } from "../raidwides";
import type { EnemyCast, ReviveReport, WindowReport } from "../report";
import { roleOf } from "../roles";
import {
  binSeries,
  clock,
  cursorInfo,
  mergeCasts,
  scaleOf,
  timelineGaps,
  type View,
  windowPhases,
} from "../timeline";
import FilterChips from "../ui/FilterChips.vue";
import TimelineFrame from "./TimelineFrame.vue";

// The pull on one time axis: DPS and boss HP, phases, enemy casts, raidwides, deaths and party buffs, for the team
// or only the members chosen. With person set it shows that member's DPS and deaths, and the person page adds
// their own lanes (the lanes slot) and party buff stretches (the bands slot) in place of the team's buff rows.
const props = defineProps<{
  window: WindowReport;
  label: (player: number) => string;
  person?: number | undefined;
  // The stretch the axis shows when zoomed in.
  view?: View | undefined;
}>();
// Every party buff in one row: their spans joined, each with the buffs in it.
const teamBuffs = computed(() =>
  mergeSpans(
    [],
    props.window.buffBands.flatMap((b) => b.spans),
  ).map(([from, to]) => ({
    from,
    to,
    names: props.window.buffBands
      .filter((b) => b.spans.some(([f, e]) => f < to && e > from))
      .map((b) => b.name),
  })),
);
const range = defineModel<[number, number] | undefined>("range", {
  required: true,
});
const emit = defineEmits<{ death: [index: number] }>();
type Place = {
  left: (ms: number) => string;
  width: (from: number, to: number) => string;
};
const slots = defineSlots<{
  tools?: () => unknown;
  // A member's own lanes under the fight's, and marks across every lane; both placed on this axis.
  lanes?: (p: Place) => unknown;
  bands?: (p: Place) => unknown;
  tip?: () => unknown;
  below?: () => unknown;
  fold?: (p: { lanes: string }) => unknown;
}>();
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
const scale = computed(() => scaleOf(span.value, props.view));
const left = (offsetMs: number) => scale.value.left(offsetMs);
const width = (from: number, to: number) => scale.value.width(from, to);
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

// Rows left out and why (timelineGaps); listed in the tip.
const gaps = computed(() =>
  timelineGaps(props.window, props.person).map((k) => t(`gap.${k}`)),
);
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
    :class="{ team: person === undefined }"
    v-model:range="range"
    v-model:cursor="cursor"
    :span-ms="span"
    :value-text="infoText"
    :tip="t('timeline.tip')"
    :view="view"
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
      <slot name="tip" />
    </template>
    <template #tools><slot name="tools" /></template>
    <template #below><slot name="below" /></template>
    <template v-if="slots.fold" #fold="{ lanes }"
      ><slot name="fold" :lanes="lanes" /></template
    >
    <template #bands
      ><slot name="bands" :left="left" :width="width" /></template
    >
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
    <span v-if="person !== undefined" class="group">{{
      t("timeline.group.fight")
    }}</span>
    <span class="label">{{
      who === "team" ? t("timeline.lane.dps") : "DPS"
    }}</span>
    <div class="cell plot">
      <svg
        :viewBox="`0 0 ${W} ${H}`"
        preserveAspectRatio="none"
        role="img"
        :style="view ? { left: left(0), width: width(0, span) } : undefined"
      >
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
        :style="{ height: `${Math.max(20, casts.lanes * 10 + 4)}px` }"
        aria-hidden="true"
      >
        <b
          v-for="(c, i) in casts.bars"
          :key="i"
          :style="{
            left: c.left,
            width: c.width,
            top: `${casts.lanes === 1 ? 6 : c.lane * 10 + 2}px`,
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
          :class="isWipe(r) ? 'wipe' : { bare: r.unmitigated }"
          :style="{ left: left(r.offsetMs) }"
          :title="`${clock(r.offsetMs)} ${skillName(r.actionId, r.action)}${isWipe(r) ? `・${t('raidwide.wipe')}` : ''}`"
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

    <template v-if="person === undefined && teamBuffs.length">
      <span class="label">{{ t("timeline.lane.buffs") }}</span>
      <div class="cell bars" aria-hidden="true">
        <b
          v-for="(b, i) in teamBuffs"
          :key="i"
          class="buff"
          :style="{ left: left(b.from), width: width(b.from, b.to) }"
          :title="`${clock(b.from)}–${clock(b.to)} ${list(b.names)}`"
        ></b>
      </div>
    </template>

    <slot name="lanes" :left="left" :width="width" />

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
/* A phone shows the team's chart, raidwides and deaths only, without row names (as the board). */
@media (width < 720px) {
  .team .who,
  .team .label,
  .team .phases,
  .team .casts,
  .team .bars {
    display: none;
  }
}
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
.group {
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
.cell {
  position: relative;
  height: 20px;
  /* Both axes, as the margin needs: a mark at either end keeps its whole shape. */
  overflow: clip;
  overflow-clip-margin: 8px;
  cursor: crosshair;
}
.cell b,
.cell i {
  position: absolute;
}
.plot {
  height: 110px;
  border-bottom: 1px solid var(--line);
}
.plot svg {
  position: absolute;
  inset-block: 0;
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.plot rect {
  fill: color-mix(in srgb, var(--accent) 40%, var(--panel));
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
  border-radius: 4px;
  background: var(--muted);
}
.raidwide {
  top: 4px;
  width: 12px;
  height: 12px;
  translate: -50% 0;
  rotate: 45deg;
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
/* A wipe attack: an × in the text color, apart from both diamonds (EventMark draws it the same). */
.raidwide.wipe {
  border: none;
  background:
    linear-gradient(var(--text) 0 0) center / 100% 3px no-repeat,
    linear-gradient(var(--text) 0 0) center / 3px 100% no-repeat;
}
/* A hollow green ring: someone back up. */
.revive {
  top: 2px;
  box-sizing: border-box;
  width: 16px;
  height: 16px;
  translate: -50% 0;
  border: 2px solid var(--good);
  border-radius: 50%;
}
.death {
  position: absolute;
  top: 0;
  width: 20px;
  min-width: 0;
  height: 20px;
  min-height: 0;
  padding: 0;
  border: 0;
  translate: -50% 0;
  border-radius: 50%;
  background: var(--bad);
}
/* A larger touch area than the dot; the lane clips 8px past its edge, so it stops at 30px. */
.death::after {
  content: "";
  position: absolute;
  inset: -8px;
  border-radius: 50%;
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
  top: 5px;
  height: 10px;
  border-radius: 3px;
}
.buff {
  background: var(--buff);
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
