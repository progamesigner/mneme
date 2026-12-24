<script setup lang="ts">
import { onBeforeUnmount, useId, useTemplateRef } from "vue";
import { dismissOutside } from "./dismiss-outside";

// A small button that opens a short explanation next to it; pressing or focusing anything else, or Esc, closes it.
// The trigger is an "i" by default; the trigger slot replaces it (a status icon, for example).
// end: the button sits at the end of a line, so the tip opens toward the start.
defineProps<{ label: string; end?: boolean }>();
const slots = defineSlots<{
  default?: () => unknown;
  trigger?: () => unknown;
}>();
const id = useId();
const button = useTemplateRef("button");
const tip = useTemplateRef("tip");
let stop: (() => void) | undefined;
const onToggle = (event: ToggleEvent) => {
  stop?.();
  stop = undefined;
  const el = tip.value;
  if (event.newState === "open" && button.value && el)
    stop = dismissOutside(document, [button.value, el], () => el.hidePopover());
};
onBeforeUnmount(() => stop?.());
</script>

<template>
  <button
    ref="button"
    type="button"
    :class="slots.trigger ? 'custom' : 'ib'"
    :popovertarget="id"
    :aria-label="label"
  >
    <slot name="trigger">i</slot>
  </button>
  <div
    :id="id"
    ref="tip"
    popover
    class="tip"
    :class="{ end }"
    @toggle="onToggle"
  >
    <slot />
  </div>
</template>

<style scoped>
.ib {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: 18px;
  height: 18px;
  margin: 3px;
  border: 1px solid var(--line);
  border-radius: 50%;
  color: var(--muted);
  font: 700 var(--fs-label) / 1 var(--font);
  vertical-align: middle;
  position: relative;
}
/* The hit area is --hit around the circle on every pointer, without changing its look. */
.ib::after {
  content: "";
  position: absolute;
  inset: calc((18px - var(--hit)) / 2);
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
  position: relative;
}
.custom::after {
  content: "";
  position: absolute;
  inset: min(0px, calc((100% - var(--hit)) / 2));
}
.custom:hover :slotted(.tag) {
  background: var(--raise);
}
/* 8 px from screen edges; 100vw counts a desktop scrollbar, so 32 px leaves room for it too. */
.tip {
  box-sizing: border-box;
  width: min(326px, calc(100vw - 32px));
  margin: 8px;
  padding: 12px;
  background: var(--raise);
  color: var(--text);
  border: var(--bw) solid var(--line);
  border-radius: var(--r-in);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.28);
  font: 400 var(--fs-body) / 1.55 var(--font);
  text-align: start;
  white-space: normal;
  position-area: block-end span-inline-end;
  position-try-fallbacks:
    flip-block,
    flip-inline,
    flip-block flip-inline,
    block-end span-all,
    block-start span-all;
}
.tip.end {
  position-area: block-end span-inline-start;
}
</style>
