<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";

// A time in the fight behind a crosshair: pressing it selects that stretch on the timeline. pressed marks the one
// selected now. still draws the same label without a button, inside a control that is already a button (a card).
// precise keeps minutes:seconds on the chip and gives the tenths in its title and spoken name.
const props = withDefaults(
  defineProps<{
    fromMs: number;
    toMs?: number | undefined;
    pressed?: boolean | undefined;
    still?: boolean;
    precise?: boolean;
  }>(),
  { still: false },
);
const emit = defineEmits<{ pick: [] }>();
const { t } = useI18n();
const { duration, elapsed } = useFormat();
const text = computed(() =>
  props.toMs === undefined || props.toMs <= props.fromMs
    ? duration(Math.max(0, props.fromMs))
    : `${duration(Math.max(0, props.fromMs))}–${duration(props.toMs)}`,
);
const exact = computed(() =>
  props.precise ? elapsed(Math.max(0, props.fromMs)) : undefined,
);
</script>

<template>
  <span v-if="still" class="time-chip" :class="{ on: pressed }">
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M12 1v5M12 18v5M1 12h5M18 12h5" />
    </svg>
    {{ text }}
  </span>
  <button
    v-else
    type="button"
    class="time-chip hit"
    :class="{ on: pressed }"
    :aria-pressed="pressed"
    :aria-label="t('ui.timeAt', { range: exact ?? text })"
    :title="exact"
    @click="emit('pick')"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="7" />
      <path d="M12 1v5M12 18v5M1 12h5M18 12h5" />
    </svg>
    {{ text }}
  </button>
</template>

<style scoped>
.time-chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 0;
  min-width: 0;
  padding: 2px 8px;
  border-radius: 999px;
  background: var(--soft);
  color: var(--accent);
  font-size: var(--fs-label);
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.time-chip.on {
  background: var(--accent);
  color: var(--on-accent);
}
button.time-chip:hover:not(.on) {
  background: color-mix(in srgb, var(--accent) 18%, var(--soft));
}
/* The chip stays small; its hit area grows to --hit around it. */
.hit::after {
  content: "";
  position: absolute;
  inset: calc((100% - var(--hit)) / 2) -4px;
}
svg {
  flex: none;
  width: 12px;
  height: 12px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
}
</style>
