<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { binSeries, type WindowReport } from "./report";

const props = defineProps<{ window: WindowReport }>();
const emit = defineEmits<{ death: [index: number] }>();

// "team" or a player number.
const who = ref<number | "team">("team");
watch(
  () => props.window.windowId,
  () => {
    who.value = "team";
  },
);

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
            玩家 {{ row.player }}（{{
              row.abbreviation === "unknown" ? "未知" : row.abbreviation
            }}）
          </option>
        </select>
      </label>
      <span
        >每 {{ chart.binMs / 1000 }} 秒平均 DPS，最高
        {{ number.format(chart.max) }}</span
      >
    </div>
    <div class="plot">
      <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
        <title>{{ who === "team" ? "全隊" : `玩家 ${who}` }}的每秒傷害</title>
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
      </svg>
      <button
        v-for="(d, i) in window.deaths"
        :key="i"
        type="button"
        class="marker"
        :style="{ left: left(d.offsetMs) }"
        :aria-label="`玩家 ${d.player} 在 ${clock(d.offsetMs)} 死亡，查看死前經過`"
        :title="`玩家 ${d.player} 死亡（${clock(d.offsetMs)}）`"
        @click="emit('death', i)"
      ></button>
    </div>
    <div class="axis">
      <span>0:00</span>
      <span>{{ clock(span / 2) }}</span>
      <span>{{ clock(span) }}</span>
    </div>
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
.plot {
  position: relative;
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
.marker:focus-visible {
  outline: 2px solid white;
}
.axis {
  display: flex;
  justify-content: space-between;
  font-size: 12px;
  color: var(--muted);
}
</style>
