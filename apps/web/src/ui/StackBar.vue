<script setup lang="ts">
import { computed } from "vue";

// One stacked bar: its parts side by side, a part striped where it is of a different kind (pet damage, an
// estimate). max comes from outside so the bars of a table share one scale. label says what the bar shows.
const props = defineProps<{
  segments: readonly {
    value: number;
    tone:
      | "accent"
      | "good"
      | "bad"
      | "hold"
      | "gold"
      | "buff"
      | "self"
      | "muted";
    striped?: boolean;
    // A lighter shade of the tone, for a part that belongs with the one before it.
    pale?: boolean;
  }[];
  max: number;
  label: string;
}>();
const parts = computed(() =>
  props.segments
    .filter((s) => s.value > 0)
    .map((s) => ({
      ...s,
      width: `${props.max > 0 ? (Math.min(s.value, props.max) / props.max) * 100 : 0}%`,
    })),
);
</script>

<template>
  <span class="stack" role="img" :aria-label="label">
    <span
      v-for="(s, i) in parts"
      :key="i"
      class="part filled"
      :class="[s.tone, { striped: s.striped, pale: s.pale }]"
      :style="{ width: s.width }"
    ></span>
  </span>
</template>

<style scoped>
.stack {
  display: flex;
  width: 100%;
  min-width: 48px;
  height: 8px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--hair);
}
.part {
  flex: none;
  height: 100%;
}
.part + .part {
  border-inline-start: 1px solid var(--panel);
}
.gold {
  --tone: var(--gold);
}
.self {
  --tone: var(--self);
}
@media (forced-colors: active) {
  .stack {
    forced-color-adjust: none;
  }
}
</style>
