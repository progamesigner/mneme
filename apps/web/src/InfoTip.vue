<script setup lang="ts">
import { useId } from "vue";

// An "i" button that opens a short explanation next to it; click outside or Esc closes it (popover="auto").
defineProps<{ label: string }>();
const id = useId();
</script>

<template>
  <button type="button" class="ib" :popovertarget="id" :aria-label="label">
    i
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
  padding: 0;
  border: 1px solid var(--line);
  border-radius: 50%;
  background: none;
  color: var(--muted);
  font: 700 11px / 1 var(--font);
  cursor: pointer;
  vertical-align: middle;
  min-height: 0;
  /* A 24px target around the 18px circle. */
  margin: 3px;
}
.ib:hover {
  color: var(--text);
  border-color: var(--muted);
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
