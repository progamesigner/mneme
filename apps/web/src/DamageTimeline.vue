<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import GameIcon from "./GameIcon.vue";
import { actionName } from "./i18n";
import { actionIcon } from "./icons";
import { personalAnalysis } from "./personal";
import type { ReviveReport, WindowReport } from "./report";
import {
  binSeries,
  cursorInfo,
  mergeCasts,
  rangeStats,
  timelineGaps,
  windowPhases,
} from "./timeline";

// label names a player by number ("玩家 n" in zh-TW), or the character name when the page shows names.
const props = defineProps<{
  window: WindowReport;
  label: (player: number) => string;
}>();
const emit = defineEmits<{ death: [index: number] }>();
const { t, locale } = useI18n();

// "team" or a player number.
const who = ref<number | "team">("team");
// The selected range in ms from the window start, while dragging too; undefined when none.
const range = ref<[number, number]>();
// The shared cursor in ms from the window start: one line across the plot and every track.
const cursor = ref<number>();
watch(
  () => props.window.windowId,
  () => {
    who.value = "team";
    range.value = undefined;
    cursor.value = undefined;
  },
);

// Context around a focused stretch, so the lead-in and what follows are in view.
const FOCUS_PAD_MS = 5000;
// Shows one player's track (or the team) and selects [fromMs, toMs] with some context; used by advice and event links.
defineExpose({
  // Shows one player's track (or the team) and keeps the range and cursor.
  choose(player: number | "team") {
    who.value = player;
  },
  focus(player: number | "team", fromMs: number, toMs: number) {
    who.value = player;
    cursor.value = fromMs;
    range.value = [
      Math.max(0, fromMs - FOCUS_PAD_MS),
      Math.min(span.value, toMs + FOCUS_PAD_MS),
    ];
  },
});

const numberFormat = computed(
  () => new Intl.NumberFormat(locale.value, { maximumFractionDigits: 0 }),
);
const number = { format: (n: number) => numberFormat.value.format(n) };
const list = (items: readonly string[]) => items.join(t("listSep"));
const skillName = (id: number, logged: string) =>
  actionName(id, logged) || t("noName");
// An enemy cast as "source：action" (the separator is the language's).
const castName = (c: { source: string; actionId: number; action: string }) =>
  `${c.source}${t("nameColon")}${skillName(c.actionId, c.action)}`;
const clock = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
// Bars are capped so a long fight stays readable at 320 px.
const MAX_BARS = 150;
const W = 1000;
const H = 200;

const span = computed(() => {
  const s = props.window.series;
  return props.window.durationMs ?? (s ? s.total.length * s.bucketMs : 0);
});
const chart = computed(() => {
  const s = props.window.series;
  if (s === undefined || span.value <= 0) return undefined;
  const buckets =
    who.value === "team"
      ? s.total
      : (s.players.find((p) => p.player === who.value)?.buckets ??
        s.total.map(() => 0));
  const { binMs, dps } = binSeries(buckets, s.bucketMs, span.value, MAX_BARS);
  const max = Math.max(1, ...dps);
  const bars = dps.map((v, i) => {
    const from = i * binMs;
    const to = Math.min(span.value, from + binMs);
    return {
      x: (from / span.value) * W,
      width: Math.max(0, ((to - from) / span.value) * W - 1),
      height: (v / max) * H,
      label: `${clock(from)}–${clock(to)} · ${number.format(v)} DPS`,
    };
  });
  return { binMs, max, bars };
});
// Enemy cast bars in lanes: each goes to the first lane free at its start, so overlapping casts stack;
// past MAX_LANES they share the last lane.
const LANE_PX = 14;
const MAX_LANES = 6;
const casts = computed(() => {
  const ends: number[] = [];
  const list = mergeCasts(props.window.enemyCasts).map((c) => {
    const to = c.offsetMs + Math.max(c.castMs ?? 0, 0);
    let lane = ends.findIndex((end) => end <= c.offsetMs);
    if (lane < 0)
      lane = ends.length < MAX_LANES ? ends.push(0) - 1 : MAX_LANES - 1;
    // A bar keeps its lane at least 1% of the span, so instant casts stay visible.
    ends[lane] = Math.max(to, c.offsetMs + span.value / 100);
    return {
      ...c,
      lane,
      left: left(c.offsetMs),
      width: `${Math.max(0.3, ((to - c.offsetMs) / span.value) * 100)}%`,
      label: `${clock(c.offsetMs)} ${castName(c)}${
        c.castMs
          ? t("timeline.castTime", { s: (c.castMs / 1000).toFixed(1) })
          : ""
      }${c.count > 1 ? ` ×${c.count}` : ""}`,
    };
  });
  return { list, lanes: ends.length };
});
// Dragging across the plot selects a range; the inputs below do the same from the keyboard.
const plot = ref<HTMLElement>();
let anchor: number | undefined;
const msAt = (event: PointerEvent) => {
  const box = plot.value?.getBoundingClientRect();
  if (!box || box.width === 0) return 0;
  const share = Math.min(
    1,
    Math.max(0, (event.clientX - box.left) / box.width),
  );
  return share * span.value;
};
const down = (event: PointerEvent) => {
  if ((event.target as Element).closest("button")) return;
  anchor = msAt(event);
  plot.value?.setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  if (anchor === undefined) return;
  const at = msAt(event);
  range.value = [Math.min(anchor, at), Math.max(anchor, at)];
};
const up = (event: PointerEvent) => {
  move(event);
  anchor = undefined;
  // A click without a drag clears the range.
  if (range.value && range.value[1] - range.value[0] < span.value / 200)
    range.value = undefined;
};
// The cursor follows the pointer anywhere over the lanes; arrows move it by 1 s (Shift: 10 s), Home/End jump to
// the ends, [ and ] set the range's start and end at it, Escape clears the range.
const stack = ref<HTMLElement>();
const hover = (event: PointerEvent) => {
  const box = stack.value?.getBoundingClientRect();
  if (!box || box.width === 0) return;
  cursor.value =
    Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)) *
    span.value;
};
const key = (event: KeyboardEvent) => {
  const at = cursor.value ?? range.value?.[0] ?? 0;
  const step = event.shiftKey ? 10000 : 1000;
  const moves: Record<string, number> = {
    ArrowLeft: at - step,
    ArrowRight: at + step,
    Home: 0,
    End: span.value,
  };
  if (event.key in moves) {
    cursor.value = Math.min(span.value, Math.max(0, moves[event.key] ?? 0));
  } else if (event.key === "[" || event.key === "]") {
    const edge = event.key === "[" ? 0 : 1;
    const next: [number, number] = range.value
      ? [...range.value]
      : [at, span.value];
    next[edge] = at;
    range.value = [Math.min(...next), Math.max(...next)];
  } else if (event.key === "Escape" && range.value) {
    range.value = undefined;
  } else return;
  event.preventDefault();
};
// Phase labels on the plot, only when downtime splits the window.
const phases = computed(() => {
  const list = windowPhases(props.window);
  return list.length > 1 ? list : [];
});
const info = computed(() =>
  cursor.value === undefined
    ? undefined
    : cursorInfo(props.window, who.value, cursor.value),
);
const infoText = computed(() => {
  const i = info.value;
  if (i === undefined || cursor.value === undefined) return "";
  return [
    t("timeline.cursorDps", {
      at: clock(cursor.value),
      dps: number.format(i.dps),
    }),
    i.hpShare === undefined
      ? ""
      : `${props.window.progress?.name} HP ${(i.hpShare * 100).toFixed(1)}%`,
    i.casting.length > 0
      ? t("timeline.cursorCasting", { list: list(i.casting.map(castName)) })
      : "",
    i.buffs.length > 0
      ? t("timeline.cursorBuffs", { list: list(i.buffs) })
      : "",
    i.last
      ? t("timeline.cursorLast", {
          name: skillName(i.last.actionId, i.last.name),
          at: clock(i.last.offsetMs),
        })
      : "",
  ]
    .filter(Boolean)
    .join(t("partSep"));
});
const setEdge = (edge: 0 | 1, seconds: string) => {
  const value = Math.min(span.value, Math.max(0, Number(seconds) * 1000));
  if (!Number.isFinite(value)) return;
  const next: [number, number] = range.value
    ? [...range.value]
    : [0, span.value];
  next[edge] = value;
  range.value = [Math.min(...next), Math.max(...next)];
};
const stats = computed(() => {
  const s = props.window.series;
  if (s === undefined || range.value === undefined) return undefined;
  return rangeStats(s, span.value, range.value[0], range.value[1]);
});
const jobOf = (player: number) => {
  const job = props.window.rows.find((r) => r.player === player)?.abbreviation;
  return job === undefined || job === "unknown" ? t("unknownJob") : job;
};
// The chosen player's casts: one row of all GCDs, then one row per skill (GCDs, abilities, others; most cast
// first within each); rows past MAX_SKILLS are counted, not drawn.
const MAX_SKILLS = 14;
const KIND_ORDER = { gcd: 0, ogcd: 1, other: 2 } as const;

const track = computed(() => {
  if (who.value === "team") return undefined;
  const mine = personalAnalysis(props.window, who.value);
  if (mine === undefined) return undefined;
  const { row } = mine;
  const skills = [...row.skills].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.casts - a.casts ||
      a.actionId - b.actionId,
  );
  const gcds = skills.filter((k) => k.kind === "gcd");
  const all = gcds.flatMap((k) => k.times);
  // Idle gaps of at least GAP_LIST_MS, drawn on the first GCD row.
  const idle = (mine.idle?.gaps ?? []).map((g) => ({
    left: left(g.offsetMs),
    width: `${(g.idleMs / span.value) * 100}%`,
    title:
      t("timeline.idleTitle", {
        at: clock(g.offsetMs),
        s: (g.idleMs / 1000).toFixed(1),
      }) + (g.long ? t("timeline.idleLong") : ""),
  }));
  // GCD windows with too many abilities, underlined on the first GCD row.
  const weaves = mine.weaves.map((w) => ({
    left: left(w.fromMs),
    width: `${((w.toMs - w.fromMs) / span.value) * 100}%`,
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
  // Stretches where a cooldown sat ready, drawn on that skill's row.
  const held = new Map(
    mine.cooldowns.flatMap((u) => {
      const spans = u.held.map(([a, b]) => ({
        left: left(a),
        width: `${((b - a) / span.value) * 100}%`,
        title: t("timeline.heldTitle", { from: clock(a), to: clock(b) }),
      }));
      // Every action of a shared group shows the group's held stretches.
      return u.actionIds.map((id) => [id, spans] as const);
    }),
  );
  return {
    weaves,
    rows: [
      ...(gcds.length > 1
        ? [
            {
              key: "all-gcd",
              icon: undefined,
              name: t("timeline.allGcd"),
              kind: t("kind.gcd"),
              type: "gcd",
              held: [],
              casts: all.length,
              ticks: all.map(left),
            },
          ]
        : []),
      ...skills.slice(0, MAX_SKILLS).map((k) => ({
        key: `${k.pet}:${k.actionId}`,
        icon: k.pet ? undefined : actionIcon(k.actionId),
        name: skillName(k.actionId, k.name) + (k.pet ? t("pet") : ""),
        kind: t(`kind.${k.kind}`),
        type: k.kind,
        casts: k.casts,
        held: k.pet ? [] : (held.get(k.actionId) ?? []),
        ticks: k.times.map((t) => left(t)),
      })),
    ],
    hidden: skills.length - MAX_SKILLS,
    idle,
    statuses: mine.statuses,
  };
});
// The chosen player's rebuilt job gauges: a step line per counter gauge (viewBox 1000 x 10), waste marks,
// and for a timer gauge the stretches where it had run out.
const gaugeAmount = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1));
const gauges = computed(() => {
  if (who.value === "team" || span.value <= 0) return undefined;
  const g = personalAnalysis(props.window, who.value)?.gauges;
  if (!g) return undefined;
  const x = (t: number) =>
    (Math.min(span.value, Math.max(0, t)) / span.value) * 1000;
  const width = (a: number, b: number) => `${((b - a) / span.value) * 100}%`;
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level }),
    rows: g.tracks.map((track) => {
      const y = (v: number) => 10 - (v / track.max) * 10;
      const [first, ...rest] = track.steps;
      const d = track.timer
        ? ""
        : `M0 ${y(first?.[1] ?? 0)}${rest.map(([time, v]) => ` H${x(time)} V${y(v)}`).join("")} H1000`;
      const unit = track.timer ? t("timeline.secondUnit") : "";
      const wasted = track.timer
        ? Math.round(track.wasted / 1000)
        : track.wasted;
      const name = t(`gauge.${track.key}`);
      return {
        key: track.key,
        name,
        timer: track.timer,
        d,
        summary: track.timer
          ? t(
              "timeline.gaugeBroken",
              { n: track.down.length },
              track.down.length,
            )
          : t("timeline.gaugeWasted", { n: gaugeAmount(wasted), unit }),
        title:
          t("timeline.gaugeGenerated", {
            name,
            n: gaugeAmount(
              track.timer
                ? Math.round(track.generated / 1000)
                : track.generated,
            ),
            unit,
          }) +
          (track.timer ? "" : t("timeline.gaugeSpent", { n: track.spent })) +
          t("timeline.gaugeWastedPart", { n: gaugeAmount(wasted), unit }) +
          (track.shortfall > 0
            ? t("timeline.gaugeShortfall", { n: track.shortfall })
            : ""),
        wastes: track.wastes.map(([time, amount]) => ({
          left: left(time),
          title: `${clock(time)} ${t("timeline.gaugeWasted", {
            n: gaugeAmount(track.timer ? Math.round(amount / 1000) : amount),
            unit,
          })}`,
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
// Rows left out of the timeline and why (timelineGaps), plus the gauge rows for a job without rules.
const gaps = computed(() => {
  const player = who.value === "team" ? undefined : who.value;
  const keys = timelineGaps(props.window, player).map((key) => t(`gap.${key}`));
  if (player !== undefined && !gauges.value) keys.push(t("timeline.noGauge"));
  return keys;
});
// The main target's HP share at the end of each second, as an SVG polyline over the bars.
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
const plotTitle = computed(() =>
  t("timeline.plotTitle", {
    who: who.value === "team" ? t("timeline.team") : props.label(who.value),
  }),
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
// A death after the end sits at the right edge.
const left = (offsetMs: number) =>
  `${Math.min(100, Math.max(0, (offsetMs / span.value) * 100))}%`;
</script>
<template>
  <div v-if="chart" class="timeline">
    <div class="controls">
      <label>
        {{ t("timeline.show") }}
        <select v-model="who">
          <option value="team">{{ t("timeline.team") }}</option>
          <option
            v-for="row in window.rows"
            :key="row.player"
            :value="row.player"
          >
            {{ label(row.player) }}（{{
              row.abbreviation === "unknown"
                ? t("unknownJob")
                : row.abbreviation
            }}）
          </option>
        </select>
      </label>
      <span
        >{{
          t("timeline.legend", {
            s: chart.binMs / 1000,
            max: number.format(chart.max),
          })
        }}<template v-if="hpLine">{{
          t("timeline.legendHp", { name: window.progress?.name })
        }}</template><template v-if="window.deaths.length > 0">{{
          t("timeline.legendDeaths")
        }}</template><template v-if="window.revives.length > 0">{{
          t("timeline.legendRevives")
        }}</template></span
      >
    </div>
    <p class="readout">
      {{ infoText || t("timeline.hint") }}
    </p>
    <div
      ref="stack"
      class="stack"
      tabindex="0"
      role="slider"
      :aria-label="t('timeline.cursorLabel')"
      aria-valuemin="0"
      :aria-valuemax="Math.round(span / 1000)"
      :aria-valuenow="cursor === undefined ? 0 : Math.round(cursor / 1000)"
      :aria-valuetext="infoText || t('timeline.noCursor')"
      @pointermove="hover"
      @keydown="key"
    >
      <div
        v-if="cursor !== undefined"
        class="cursor"
        :style="{ left: left(cursor) }"
        aria-hidden="true"
      ></div>
      <div
        ref="plot"
        class="plot"
        @pointerdown="down"
        @pointermove="move"
        @pointerup="up"
        @pointercancel="up"
      >
        <div
          v-if="range"
          class="selection"
          :style="{
            left: left(range[0]),
            width: `${((range[1] - range[0]) / span) * 100}%`,
          }"
        ></div>
        <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
          <title>{{ plotTitle }}</title>
          <rect
            v-for="(bar, i) in chart.bars"
            :key="i"
            :x="bar.x"
            :y="H - bar.height"
            :width="bar.width"
            :height="bar.height"
          >
            <title>{{ bar.label }}</title>
          </rect>
          <polyline v-if="hpLine" class="hp" :points="hpLine"></polyline>
        </svg>
        <button
          v-for="(d, i) in window.deaths"
          :key="i"
          type="button"
          class="marker"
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
          @click="emit('death', i)"
        ></button>
        <span
          v-for="([ from ], i) in phases"
          :key="`p${i}`"
          class="phase"
          :style="{ left: left(from) }"
          >P{{ i + 1 }}</span
        >
        <span
          v-for="(r, i) in window.revives"
          :key="`r${i}`"
          class="revive"
          :style="{ left: left(r.offsetMs) }"
          :title="reviveText(r)"
        ></span>
      </div>
      <div
        v-if="casts.lanes > 0"
        class="lane"
        :style="{ height: `${casts.lanes * LANE_PX}px` }"
        aria-hidden="true"
      >
        <span
          v-for="(c, i) in casts.list"
          :key="i"
          :style="{
            left: c.left,
            width: c.width,
            top: `${c.lane * LANE_PX}px`,
          }"
          :title="c.label"
        ></span>
      </div>
      <div class="axis">
        <span>0:00</span>
        <span>{{ clock(span / 2) }}</span>
        <span>{{ clock(span) }}</span>
      </div>
      <div v-if="window.downtime.length > 0" class="track">
        <div class="skill">
          <span class="name">{{ t("timeline.downtime") }}</span>
          <span class="ticks" aria-hidden="true">
            <b
              v-for="([ from, to ], i) in window.downtime"
              :key="i"
              class="down"
              :style="{
                left: left(from),
                width: `${((to - from) / span) * 100}%`,
              }"
              :title="
                t('timeline.downtimeTitle', {
                  from: clock(from),
                  to: clock(to),
                })
              "
            ></b>
          </span>
        </div>
      </div>
      <div v-if="window.buffBands.length > 0" class="track">
        <p>{{ t("timeline.buffs") }}</p>
        <div v-for="b in window.buffBands" :key="b.name" class="skill">
          <span class="name" :title="b.name">{{ b.name }}</span>
          <span class="ticks" aria-hidden="true">
            <b
              v-for="([ from, to ], i) in b.spans"
              :key="i"
              :style="{
                left: left(from),
                width: `${((to - from) / span) * 100}%`,
              }"
              :title="`${clock(from)}–${clock(to)}`"
            ></b>
          </span>
        </div>
      </div>
      <div v-if="track" class="track">
        <p>{{ t("timeline.casts", { player: label(who as number) }) }}</p>
        <div v-for="r in track.rows" :key="r.key" class="skill" :class="r.type">
          <span class="name" :title="`${r.name}（${r.kind}）`"
            ><GameIcon :src="r.icon" :size="14" />{{ r.name }} ·
            {{ r.casts }}</span
          >
          <span class="ticks" aria-hidden="true">
            <template v-if="r.key === track.rows[0]?.key && r.type === 'gcd'">
              <b
                v-for="(g, i) in track.idle"
                :key="`idle${i}`"
                class="idle"
                :style="{ left: g.left, width: g.width }"
                :title="g.title"
              ></b>
              <b
                v-for="(w, i) in track.weaves"
                :key="`weave${i}`"
                class="weave"
                :style="{ left: w.left, width: w.width }"
                :title="w.title"
              ></b>
            </template>
            <b
              v-for="(h, i) in r.held"
              :key="`held${i}`"
              class="held"
              :style="{ left: h.left, width: h.width }"
              :title="h.title"
            ></b>
            <i v-for="(x, i) in r.ticks" :key="i" :style="{ left: x }"></i>
          </span>
        </div>
        <p v-if="track.hidden > 0">
          {{ t("timeline.hiddenSkills", { n: track.hidden }, track.hidden) }}
        </p>
        <template v-if="track.statuses.list.length > 0">
          <p>{{ t("timeline.statuses", { player: label(who as number) }) }}</p>
          <div
            v-for="st in track.statuses.list"
            :key="st.effectId"
            class="skill"
          >
            <span
              class="name"
              :title="
                t('timeline.statusShare', {
                  name: st.name,
                  share: Math.round(st.share * 100),
                })
              "
              >{{ st.name || t("noName") }} ·
              {{ Math.round(st.share * 100) }}%</span
            >
            <span class="ticks" aria-hidden="true">
              <b
                v-for="([ from, to ], i) in st.spans"
                :key="i"
                :class="st.mitigation ? 'guard' : 'self'"
                :style="{
                  left: left(from),
                  width: `${((to - from) / span) * 100}%`,
                }"
                :title="`${st.name} ${clock(from)}–${clock(to)}`"
              ></b>
            </span>
          </div>
          <p v-if="track.statuses.hidden > 0">
            {{
              t(
                "timeline.hiddenStatuses",
                { n: track.statuses.hidden },
                track.statuses.hidden,
              )
            }}
          </p>
        </template>
        <template v-if="gauges">
          <p v-if="gauges.rows.length > 0">
            {{ t("timeline.gauges", { player: label(who as number) }) }}
          </p>
          <div v-for="g in gauges.rows" :key="g.key" class="skill gauge">
            <span class="name" :title="g.title"
              >{{ g.name }} · {{ g.summary }}</span
            >
            <span class="ticks" aria-hidden="true">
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
                class="gauge-down"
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
            </span>
          </div>
          <p v-if="gauges.missing">{{ gauges.missing }}</p>
        </template>
      </div>
    </div>
    <p v-if="gaps.length > 0" class="gaps">
      {{ t("timeline.gaps", { list: gaps.join(t("partSep")) }) }}
    </p>
    <div class="range">
      <span>{{ t("timeline.range") }}</span>
      <input
        type="number"
        min="0"
        :max="Math.ceil(span / 1000)"
        step="1"
        :aria-label="t('timeline.rangeStart')"
        :value="range ? Math.round(range[0] / 1000) : ''"
        :placeholder="t('timeline.start')"
        @change="setEdge(0, ($event.target as HTMLInputElement).value)"
      >
      <span>{{ t("timeline.to") }}</span>
      <input
        type="number"
        min="0"
        :max="Math.ceil(span / 1000)"
        step="1"
        :aria-label="t('timeline.rangeEnd')"
        :value="range ? Math.round(range[1] / 1000) : ''"
        :placeholder="t('timeline.end')"
        @change="setEdge(1, ($event.target as HTMLInputElement).value)"
      >
      <button v-if="range" type="button" @click="range = undefined">
        {{ t("timeline.clearRange") }}
      </button>
      <span v-else>{{ t("timeline.drag") }}</span>
    </div>
    <div v-if="stats" class="stats" aria-live="polite">
      <p>
        {{
          t("timeline.rangeStats", {
            from: clock(stats.startMs),
            to: clock(stats.endMs),
            dps: number.format(stats.dps),
            damage: number.format(stats.damage),
          })
        }}
      </p>
      <table>
        <thead>
          <tr>
            <th>{{ t("timeline.member") }}</th>
            <th>{{ t("timeline.damage") }}</th>
            <th>DPS</th>
            <th>{{ t("timeline.share") }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="r in stats.rows" :key="r.player">
            <th scope="row">{{ label(r.player) }}（{{ jobOf(r.player) }}）</th>
            <td>{{ number.format(r.damage) }}</td>
            <td>{{ number.format(r.dps) }}</td>
            <td>{{ (r.share * 100).toFixed(1) }}%</td>
          </tr>
        </tbody>
      </table>
    </div>
    <details v-if="casts.list.length > 0">
      <summary>
        {{
          t("timeline.enemyCasts", { n: casts.list.length }, casts.list.length)
        }}
      </summary>
      <ol>
        <li v-for="(c, i) in casts.list" :key="i">{{ c.label }}</li>
      </ol>
    </details>
  </div>
</template>
<style scoped>
.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 14px;
  color: var(--muted);
}
select {
  min-height: 36px;
  margin-left: 6px;
  background: transparent;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 8px;
  font: inherit;
}
.stack {
  position: relative;
}
.stack:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.cursor {
  position: absolute;
  z-index: 2;
  top: 12px;
  bottom: 0;
  width: 0;
  border-left: 1px solid var(--mark);
  pointer-events: none;
}
.readout {
  min-height: 2.6em;
  margin: 8px 0 0;
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.phase {
  position: absolute;
  z-index: 1;
  top: 0;
  padding: 0 3px;
  font-size: 11px;
  color: var(--muted);
  pointer-events: none;
}
.plot {
  position: relative;
  touch-action: pan-y;
  cursor: crosshair;
  margin-top: 12px;
  height: 160px;
  border-bottom: 1px solid var(--line);
}
svg {
  display: block;
  width: 100%;
  height: 100%;
}
rect {
  fill: var(--accent);
  opacity: 0.75;
}
.hp {
  fill: none;
  stroke: var(--mark);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
  pointer-events: none;
}
rect:hover {
  opacity: 1;
}
.marker {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 2px;
  min-height: 0;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: var(--bad);
  transform: translateX(-1px);
}
.marker::before {
  content: "";
  position: absolute;
  top: -6px;
  left: -9px;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: var(--bad);
}
.revive {
  position: absolute;
  bottom: -6px;
  width: 12px;
  height: 12px;
  background: var(--good);
  transform: translateX(-6px) rotate(45deg);
}
.marker:focus-visible {
  outline: 2px solid var(--mark);
}
.gaps {
  margin: 6px 0 0;
  font-size: 12px;
  color: var(--muted);
}
.track {
  margin-top: 8px;
  font-size: 12px;
  color: var(--muted);
}
.track p {
  margin: 4px 0;
}
.skill {
  position: relative;
  height: 18px;
}
.skill .name {
  position: absolute;
  z-index: 1;
  left: 0;
  max-width: 40%;
  padding-right: 4px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  background: var(--overlay);
  pointer-events: none;
}
.ticks {
  position: absolute;
  inset: 3px 0 0;
  border-bottom: 1px solid var(--line);
}
.ticks b {
  position: absolute;
  top: 1px;
  height: 10px;
  border-radius: 2px;
  background: var(--buff);
  opacity: 0.8;
}
.ticks b.down {
  background: var(--muted);
  opacity: 0.35;
}
.ticks b.guard {
  background: var(--guard);
  opacity: 0.6;
}
.ticks b.self {
  background: var(--self);
  opacity: 0.45;
}
.gauge .ticks svg {
  position: absolute;
  inset: 1px 0 2px;
  width: 100%;
  height: calc(100% - 3px);
  overflow: visible;
}
.gauge .ticks path {
  fill: none;
  stroke: var(--gauge);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.ticks b.gauge-down {
  background: var(--alert);
  opacity: 0.45;
}
.ticks i.waste {
  top: 2px;
  width: 5px;
  height: 5px;
  margin-left: -2px;
  border-radius: 50%;
  background: var(--alert);
}
.ticks b.held {
  background: var(--hold);
  opacity: 0.3;
}
.ticks b.weave {
  top: 11px;
  height: 3px;
  background: var(--weave);
}
.ticks b.idle {
  background: var(--alert);
  opacity: 0.45;
}
.ticks i {
  position: absolute;
  top: 0;
  width: 2px;
  height: 12px;
  background: var(--accent);
  transform: translateX(-1px);
}
.ogcd .ticks i {
  background: var(--hold);
}
.other .ticks i {
  background: var(--muted);
}
.selection {
  position: absolute;
  top: 0;
  bottom: 0;
  background: var(--select);
  border-inline: 1px solid var(--mark);
  pointer-events: none;
}
.range {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  margin-top: 8px;
  font-size: 14px;
  color: var(--muted);
}
.range input {
  width: 6em;
  min-height: 36px;
  background: transparent;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 8px;
  font: inherit;
}
.range button {
  min-height: 36px;
}
.stats p {
  margin: 8px 0 4px;
}
.stats table {
  font-size: 13px;
}
.lane {
  position: relative;
  margin-top: 4px;
}
.lane span {
  position: absolute;
  height: 10px;
  border-radius: 2px;
  background: var(--hold);
}
details {
  margin-top: 8px;
  font-size: 13px;
  color: var(--muted);
}
summary {
  cursor: pointer;
  min-height: 32px;
}
details ol {
  max-height: 240px;
  overflow-y: auto;
  margin: 4px 0;
  padding-left: 24px;
}
.axis {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--muted);
}
</style>
