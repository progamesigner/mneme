<script setup lang="ts">
import { computed } from "vue";

// A ring over a native <progress>, so assistive technology reads the value; the center slot is decoration.
// segments > 1 draws that many equal arcs with gaps (burst windows hit out of all).
const props = withDefaults(
  defineProps<{
    value: number;
    max?: number;
    label: string;
    valueText?: string;
    size?: number;
    thickness?: number;
    tone?: "accent" | "warn" | "bad" | "good" | "muted";
    segments?: number;
  }>(),
  { max: 1, size: 28, tone: "accent", segments: 1 },
);
// Thin by default: a tenth of the size, at least 2 px.
const stroke = computed(
  () => props.thickness ?? Math.max(2, Math.round(props.size / 10)),
);
const slots = defineSlots<{ default?: () => unknown }>();
const share = computed(() =>
  Math.min(1, Math.max(0, props.value / (props.max || 1))),
);
// One arc per segment with a 2% gap; filled arcs first, the rest in the track color.
const fill = computed(() => {
  if (props.segments <= 1)
    return `conic-gradient(var(--fill) ${share.value * 100}%, var(--track) 0)`;
  const step = 100 / props.segments;
  const filled = Math.round(share.value * props.segments);
  const stops = Array.from({ length: props.segments }, (_, i) => {
    const color = i < filled ? "var(--fill)" : "var(--track)";
    return `${color} ${i * step}% ${(i + 1) * step - 2}%, transparent 0 ${(i + 1) * step}%`;
  });
  return `conic-gradient(${stops.join(", ")})`;
});
</script>

<template>
  <span
    class="ring"
    :style="{ '--size': `${size}px`, '--thickness': `${stroke}px` }"
  >
    <progress
      :value="value"
      :max="max"
      :aria-label="label"
      :aria-valuetext="valueText"
      :class="tone"
      :style="{ background: fill }"
    ></progress>
    <span v-if="slots.default" class="center" aria-hidden="true">
      <slot />
    </span>
  </span>
</template>

<style scoped>
.ring {
  position: relative;
  display: inline-grid;
  flex: none;
  place-items: center;
  width: var(--size);
  height: var(--size);
}
progress {
  --fill: var(--accent);
  --track: var(--hair);
  appearance: none;
  width: var(--size);
  height: var(--size);
  margin: 0;
  border: 0;
  border-radius: 50%;
  /* closest-side: 100% is the radius, so the ring is exactly --thickness wide. */
  mask-image: radial-gradient(
    closest-side,
    transparent calc(100% - var(--thickness)),
    black calc(100% - var(--thickness) + 0.5px)
  );
  /* Separate rules: one unknown vendor pseudo-element would drop a shared selector list. */
  &::-webkit-progress-bar {
    background: none;
  }
  &::-webkit-progress-value {
    background: none;
  }
  &::-moz-progress-bar {
    background: none;
  }
  &.warn {
    --fill: var(--warn);
  }
  &.bad {
    --fill: var(--bad);
  }
  &.good {
    --fill: var(--good);
  }
  &.muted {
    --fill: var(--muted);
  }
  @media (forced-colors: active) {
    forced-color-adjust: none;
    --fill: CanvasText;
    --track: Canvas;
  }
}
.center {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  font-size: calc(var(--size) / 5);
  font-weight: 700;
  line-height: 1.1;
  text-align: center;
}
</style>
