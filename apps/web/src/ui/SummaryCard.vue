<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

// One headline number of an attempt, with the same number for every attempt as small bars (this one colored)
// and where it ranks among them: "2nd highest of 9". better says which end is good, so rank 1 is the best.
const props = withDefaults(
  defineProps<{
    label: string;
    value: string;
    series: readonly (number | undefined)[];
    current: number;
    better: "high" | "low";
    tone?: "accent" | "good" | "bad" | "hold";
  }>(),
  { tone: "accent" },
);
defineSlots<{ default?: () => unknown }>();
const { t } = useI18n();
const max = computed(() =>
  Math.max(0, ...props.series.filter((v) => v !== undefined)),
);
const rank = computed(() => {
  const known = props.series.filter((v) => v !== undefined);
  const mine = props.series[props.current];
  if (known.length < 2 || mine === undefined) return undefined;
  const beats = (v: number) => (props.better === "high" ? v > mine : v < mine);
  const r = known.filter(beats).length + 1;
  const tied = known.filter((v) => v === mine).length > 1;
  const end = props.better === "high" ? "High" : "Low";
  const n = known.length;
  if (r === 1 && !tied) return t(`ui.rankBest${end}`, { n });
  return t(tied ? `ui.rankTied${end}` : `ui.rank${end}`, { n, r });
});
</script>

<template>
  <article class="summary">
    <h3 class="label">{{ label }}</h3>
    <p class="value" :class="tone">{{ value }}</p>
    <slot />
    <span v-if="series.length > 1" class="bars" aria-hidden="true">
      <span
        v-for="(v, i) in series"
        :key="i"
        class="bar"
        :class="{ on: i === current, [tone]: i === current }"
        :style="{
          height: `${v === undefined || max === 0 ? 0 : Math.max(8, (v / max) * 100)}%`,
        }"
      ></span>
    </span>
    <p v-if="rank" class="rank">{{ rank }}</p>
  </article>
</template>

<style scoped>
.summary {
  display: grid;
  gap: 4px;
  min-width: 0;
  padding: 12px 14px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--panel);
}
.label {
  color: var(--muted);
  font: 500 var(--fs-label) / 1.4 var(--font);
}
p {
  margin: 0;
}
.value {
  font: 700 var(--fs-value) / 1.2 var(--display);
  white-space: nowrap;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 24px;
}
.bar {
  flex: 1;
  max-width: 10px;
  border-radius: 2px;
  background: var(--line);
}
.rank {
  color: var(--muted);
  font-size: var(--fs-label);
}
.accent {
  --tone: var(--accent);
}
.good {
  --tone: var(--good);
}
.bad {
  --tone: var(--bad);
}
.hold {
  --tone: var(--hold);
}
.value {
  color: var(--tone, var(--text));
}
.bar.on {
  background: var(--tone);
}
</style>
