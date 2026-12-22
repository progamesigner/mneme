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
      class="part"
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
  border-radius: 4px;
  background: var(--hair);
}
.part {
  flex: none;
  height: 100%;
  background: var(--tone);
}
.part + .part {
  border-inline-start: 1px solid var(--panel);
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
.gold {
  --tone: var(--gold);
}
.buff {
  --tone: var(--buff);
}
.self {
  --tone: var(--self);
}
.muted {
  --tone: var(--muted);
}
.pale {
  background: color-mix(in srgb, var(--tone) 40%, var(--panel));
}
.striped {
  background: repeating-linear-gradient(
    135deg,
    var(--tone) 0 3px,
    color-mix(in srgb, var(--tone) 35%, transparent) 3px 6px
  );
}
@media (forced-colors: active) {
  .stack {
    forced-color-adjust: none;
  }
}
</style>
