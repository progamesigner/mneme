<script setup lang="ts">
import { computed, ref, watch } from "vue";
import GameIcon from "./GameIcon.vue";
import { actionIcon } from "./icons";
import { playerGauges } from "./job-gauges";
import {
  badWeaves,
  binSeries,
  cooldownUses,
  cursorInfo,
  deadSpans,
  gcdIdle,
  mergeCasts,
  mergeSpans,
  mitigationNames,
  personalStatuses,
  type ReviveReport,
  rangeStats,
  timelineGaps,
  type WindowReport,
  windowPhases,
} from "./report";

// label names a player by number: "玩家 n", or the character name when the page shows names.
const props = defineProps<{
  window: WindowReport;
  label: (player: number) => string;
}>();
const emit = defineEmits<{ death: [index: number] }>();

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

const number = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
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
      label: `${clock(c.offsetMs)} ${c.source}：${c.action || "（無名稱）"}${
        c.castMs ? `（詠唱 ${(c.castMs / 1000).toFixed(1)} 秒）` : ""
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
    `${clock(cursor.value)}，這一秒 ${number.format(i.dps)} DPS`,
    i.hpShare === undefined
      ? ""
      : `${props.window.progress?.name} HP ${(i.hpShare * 100).toFixed(1)}%`,
    i.casting.length > 0 ? `敵方詠唱 ${i.casting.join("、")}` : "",
    i.buffs.length > 0 ? `團隊增益 ${i.buffs.join("、")}` : "",
    i.last ? `上一個施放 ${i.last.name}（${clock(i.last.offsetMs)}）` : "",
  ]
    .filter(Boolean)
    .join("；");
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
  return job === undefined || job === "unknown" ? "未知" : job;
};
// The chosen player's casts: one row of all GCDs, then one row per skill (GCDs, abilities, others; most cast
// first within each); rows past MAX_SKILLS are counted, not drawn.
const MAX_SKILLS = 14;
const KIND_ORDER = { gcd: 0, ogcd: 1, other: 2 } as const;
const KIND_TEXT = { gcd: "GCD", ogcd: "能力技", other: "其他" } as const;
const track = computed(() => {
  if (who.value === "team") return undefined;
  const row = props.window.rows.find((r) => r.player === who.value);
  if (row === undefined) return undefined;
  const skills = [...row.skills].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.casts - a.casts ||
      a.actionId - b.actionId,
  );
  const gcds = skills.filter((k) => k.kind === "gcd");
  const all = gcds.flatMap((k) => k.times);
  const deaths = props.window.deaths
    .filter((d) => d.player === who.value)
    .map((d) => d.offsetMs);
  // Idle gaps of at least GAP_LIST_MS, drawn on the first GCD row.
  const idle = (
    gcdIdle(row.skills, deaths, props.window.downtime)?.gaps ?? []
  ).map((g) => ({
    left: left(g.offsetMs),
    width: `${(g.idleMs / span.value) * 100}%`,
    title: `${clock(g.offsetMs)} 起空轉 ${(g.idleMs / 1000).toFixed(1)} 秒${g.long ? "（可能是轉場或機制）" : ""}`,
  }));
  // GCD windows with too many abilities, underlined on the first GCD row.
  const weaves = badWeaves(row.skills, deaths, props.window.downtime).map(
    (w) => ({
      left: left(w.fromMs),
      width: `${((w.toMs - w.fromMs) / span.value) * 100}%`,
      title: `${clock(w.fromMs)} 插了 ${w.weaves} 個能力技（可插 ${w.allowed} 個），下一個 GCD 晚了 ${(w.delayMs / 1000).toFixed(1)} 秒${w.long ? "（可能是機制）" : ""}`,
    }),
  );
  // Stretches where a cooldown sat ready, drawn on that skill's row.
  const held = new Map(
    cooldownUses(
      row.skills.filter((k) => !k.pet),
      props.window.durationMs ?? 0,
      mergeSpans(deadSpans(props.window, who.value), props.window.downtime),
    ).flatMap((u) => {
      const spans = u.held.map(([a, b]) => ({
        left: left(a),
        width: `${((b - a) / span.value) * 100}%`,
        title: `${clock(a)}–${clock(b)} 冷卻已轉好未使用`,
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
              name: "全部 GCD",
              kind: "GCD",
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
        name: `${k.name || "（無名稱）"}${k.pet ? "（寵物）" : ""}`,
        kind: KIND_TEXT[k.kind],
        type: k.kind,
        casts: k.casts,
        held: k.pet ? [] : (held.get(k.actionId) ?? []),
        ticks: k.times.map((t) => left(t)),
      })),
    ],
    hidden: skills.length - MAX_SKILLS,
    idle,
    statuses: personalStatuses(row, mitigationNames(props.window.rows)),
  };
});
// The chosen player's rebuilt job gauges: a step line per counter gauge (viewBox 1000 x 10), waste marks,
// and for a timer gauge the stretches where it had run out.
const gaugeAmount = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1));
const gauges = computed(() => {
  if (who.value === "team" || span.value <= 0) return undefined;
  const g = playerGauges(props.window, who.value);
  if (!g) return undefined;
  const x = (t: number) =>
    (Math.min(span.value, Math.max(0, t)) / span.value) * 1000;
  const width = (a: number, b: number) => `${((b - a) / span.value) * 100}%`;
  return {
    missing: g.missing,
    rows: g.tracks.map((t) => {
      const y = (v: number) => 10 - (v / t.max) * 10;
      const [first, ...rest] = t.steps;
      const d = t.timer
        ? ""
        : `M0 ${y(first?.[1] ?? 0)}${rest.map(([time, v]) => ` H${x(time)} V${y(v)}`).join("")} H1000`;
      const unit = t.timer ? "秒" : "";
      const wasted = t.timer ? Math.round(t.wasted / 1000) : t.wasted;
      return {
        key: t.key,
        name: t.name,
        timer: t.timer,
        d,
        summary: t.timer
          ? `斷了 ${t.down.length} 次`
          : `溢出 ${gaugeAmount(wasted)}${unit}`,
        title:
          `${t.name}：產生 ${gaugeAmount(t.timer ? Math.round(t.generated / 1000) : t.generated)}${unit}` +
          (t.timer ? "" : `，使用 ${t.spent}`) +
          `，溢出 ${gaugeAmount(wasted)}${unit}` +
          (t.shortfall > 0
            ? `；有 ${t.shortfall} 的使用找不到來源（可能是開怪前累積的量）`
            : ""),
        wastes: t.wastes.map(([time, amount]) => ({
          left: left(time),
          title: `${clock(time)} 溢出 ${gaugeAmount(t.timer ? Math.round(amount / 1000) : amount)}${unit}`,
        })),
        down: t.down.map(([a, b]) => ({
          left: left(a),
          width: width(a, b),
          title: `${clock(a)}–${clock(b)} ${t.name}中斷`,
        })),
      };
    }),
  };
});
// Rows left out of the timeline and why (timelineGaps), plus the gauge rows for a job without rules.
const gaps = computed(() => {
  const player = who.value === "team" ? undefined : who.value;
  const list = timelineGaps(props.window, player);
  if (player !== undefined && !gauges.value)
    list.push("職業量譜：職業不明或是基本職業，沒有量譜規則");
  return list;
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
const reviveText = (r: ReviveReport) =>
  `${props.label(r.player)} 在 ${clock(r.offsetMs)} 復活` +
  (r.raiser === undefined || r.raiseOffsetMs === undefined
    ? "（沒有記到復活技能）"
    : `（${props.label(r.raiser)} 在 ${clock(r.raiseOffsetMs)} 施放）`);
// A death after the end sits at the right edge.
const left = (offsetMs: number) =>
  `${Math.min(100, Math.max(0, (offsetMs / span.value) * 100))}%`;
</script>
<template>
  <div v-if="chart" class="timeline">
    <div class="controls">
      <label>
        顯示
        <select v-model="who">
          <option value="team">全隊</option>
          <option
            v-for="row in window.rows"
            :key="row.player"
            :value="row.player"
          >
            {{ label(row.player) }}（{{
              row.abbreviation === "unknown" ? "未知" : row.abbreviation
            }}）
          </option>
        </select>
      </label>
      <span
        >每 {{ chart.binMs / 1000 }} 秒平均 DPS，最高
        {{ number.format(chart.max)
        }}<template v-if="hpLine"
          >；白線是{{ window.progress?.name }}的 HP（0–100%）</template
        ><template v-if="window.deaths.length > 0"
          >；紅點是死亡（點開看死前經過）</template
        ><template v-if="window.revives.length > 0"
          >；綠色菱形是復活</template
        ></span
      >
    </div>
    <p class="readout">
      {{
        infoText ||
        "把游標移到圖上，或選取下方的時間軸後用方向鍵，可看同一時間各列的狀況。"
      }}
    </p>
    <div
      ref="stack"
      class="stack"
      tabindex="0"
      role="slider"
      aria-label="時間游標（方向鍵移動，Shift 一次 10 秒；[ 和 ] 設定區間起點與終點）"
      aria-valuemin="0"
      :aria-valuemax="Math.round(span / 1000)"
      :aria-valuenow="cursor === undefined ? 0 : Math.round(cursor / 1000)"
      :aria-valuetext="infoText || '未放置游標'"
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
          <title>{{ who === "team" ? "全隊" : label(who) }}的每秒傷害</title>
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
          :aria-label="`${label(d.player)} 在 ${clock(d.offsetMs)} 死亡，查看死前經過`"
          :title="`${label(d.player)} 死亡（${clock(d.offsetMs)}）`"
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
          <span class="name">敵人都無法選取</span>
          <span class="ticks" aria-hidden="true">
            <b
              v-for="([ from, to ], i) in window.downtime"
              :key="i"
              class="down"
              :style="{
                left: left(from),
                width: `${((to - from) / span) * 100}%`,
              }"
              :title="`${clock(from)}–${clock(to)} 敵人都無法選取，不算 GCD 空轉與冷卻延遲`"
            ></b>
          </span>
        </div>
      </div>
      <div v-if="window.buffBands.length > 0" class="track">
        <p>團隊增益（任一位玩家身上有就算，同一增益的不同 id 合併）</p>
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
        <p>
          {{ label(who as number) }} 的施放（第一列是全部 GCD，紅色區段是超過 2
          秒的 GCD 空轉，黃色底線是插了太多能力技的 GCD；接著每列一個技能，依
          GCD、能力技、其他排列，各組內依次數排序；淡橘色區段是冷卻已轉好但還沒用）
        </p>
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
          另有 {{ track.hidden }} 個技能未畫出，完整清單在成員表展開的技能表。
        </p>
        <template v-if="track.statuses.list.length > 0">
          <p>
            {{ label(who as number) }}
            身上的狀態（綠色是這場有人用過的減傷，藍色是其他狀態；團隊增益與幾乎整場都在的狀態不列）
          </p>
          <div
            v-for="st in track.statuses.list"
            :key="st.effectId"
            class="skill"
          >
            <span
              class="name"
              :title="`${st.name}：${Math.round(st.share * 100)}% 的時間`"
              >{{ st.name || "（無名稱）" }} ·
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
            另有 {{ track.statuses.hidden }}
            個狀態未畫出，完整清單在成員表展開的「狀態覆蓋率」。
          </p>
        </template>
        <template v-if="gauges">
          <p v-if="gauges.rows.length > 0">
            {{ label(who as number) }}
            的職業量譜（由施放推算，依 100
            級規則；紅點是溢出，紅色區段是持續效果中斷）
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
    <p v-if="gaps.length > 0" class="gaps">沒有畫出：{{ gaps.join("；") }}。</p>
    <div class="range">
      <span>區間（秒）</span>
      <input
        type="number"
        min="0"
        :max="Math.ceil(span / 1000)"
        step="1"
        aria-label="區間開始（秒）"
        :value="range ? Math.round(range[0] / 1000) : ''"
        placeholder="開始"
        @change="setEdge(0, ($event.target as HTMLInputElement).value)"
      >
      <span>到</span>
      <input
        type="number"
        min="0"
        :max="Math.ceil(span / 1000)"
        step="1"
        aria-label="區間結束（秒）"
        :value="range ? Math.round(range[1] / 1000) : ''"
        placeholder="結束"
        @change="setEdge(1, ($event.target as HTMLInputElement).value)"
      >
      <button v-if="range" type="button" @click="range = undefined">
        清除區間
      </button>
      <span v-else>或在圖上拖曳選取</span>
    </div>
    <div v-if="stats" class="stats" aria-live="polite">
      <p>
        {{ clock(stats.startMs) }}–{{ clock(stats.endMs) }}：全隊
        {{ number.format(stats.dps) }} DPS，傷害
        {{ number.format(stats.damage) }}（以整秒計）
      </p>
      <table>
        <thead>
          <tr>
            <th>成員</th>
            <th>傷害</th>
            <th>DPS</th>
            <th>占比</th>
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
        敵方詠唱 {{ casts.list.length }} 次（圖下方的橘色條；同名技能 0.5
        秒內同時開始的算一次，標 ×數量）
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
  border-left: 1px solid #fff;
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
  stroke: white;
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
  background: #ff9b8f;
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
  background: #ff9b8f;
}
.revive {
  position: absolute;
  bottom: -6px;
  width: 12px;
  height: 12px;
  background: #7ee0a8;
  transform: translateX(-6px) rotate(45deg);
}
.marker:focus-visible {
  outline: 2px solid white;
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
  background: rgb(25 31 38 / 0.8);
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
  background: #c9a0ff;
  opacity: 0.8;
}
.ticks b.down {
  background: var(--muted);
  opacity: 0.35;
}
.ticks b.guard {
  background: #5fd3a0;
  opacity: 0.6;
}
.ticks b.self {
  background: #6fb7ff;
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
  stroke: #9fd1ff;
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.ticks b.gauge-down {
  background: #ff6b6b;
  opacity: 0.45;
}
.ticks i.waste {
  top: 2px;
  width: 5px;
  height: 5px;
  margin-left: -2px;
  border-radius: 50%;
  background: #ff6b6b;
}
.ticks b.held {
  background: #f0b35a;
  opacity: 0.3;
}
.ticks b.weave {
  top: 11px;
  height: 3px;
  background: #ffd84d;
}
.ticks b.idle {
  background: #ff6b6b;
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
  background: #f0b35a;
}
.other .ticks i {
  background: var(--muted);
}
.selection {
  position: absolute;
  top: 0;
  bottom: 0;
  background: rgb(255 255 255 / 0.12);
  border-inline: 1px solid white;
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
  background: #f0b45a;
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
