<script setup lang="ts">
import { useId } from "vue";

// A small button that opens a short explanation next to it; click outside or Esc closes it (popover="auto").
// The trigger is an "i" by default; the trigger slot replaces it (a status icon, for example).
defineProps<{ label: string }>();
const slots = defineSlots<{
  default?: () => unknown;
  trigger?: () => unknown;
}>();
const id = useId();
</script>

<template>
  <button
    type="button"
    :class="slots.trigger ? 'custom' : 'ib'"
    :popovertarget="id"
    :aria-label="label"
  >
    <slot name="trigger">i</slot>
  </button>
  <div :id="id" popover class="tip"><slot /></div>
</template>

<style scoped>
.ib {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 18px;
  height: 18px;
  /* A 24px target around the 18px circle. */
  margin: 3px;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--muted);
  font: 700 12px / 1 var(--font);
  vertical-align: middle;
  position: relative;
}
/* On touch screens the hit area grows to 44 px around the circle without changing its look. */
@media (pointer: coarse) {
  .ib::after {
    content: "";
    position: absolute;
    inset: -13px;
  }
}
.ib:hover {
  color: var(--text);
  border-color: var(--muted);
}
.custom {
  display: inline-grid;
  place-items: center;
  flex: none;
  min-width: 24px;
  min-height: 24px;
  vertical-align: middle;
}
.tip {
  width: min(300px, calc(100vw - 24px));
  margin: 6px 0;
  padding: 10px 12px;
  background: var(--raise);
  color: var(--text);
  border: var(--bw) solid var(--line);
  border-radius: 8px;
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.28);
  font: 400 13px / 1.55 var(--font);
  text-align: start;
  white-space: normal;
  position-area: block-end span-inline-end;
  position-try-fallbacks:
    flip-block,
    flip-inline,
    flip-block flip-inline;
}
</style>
