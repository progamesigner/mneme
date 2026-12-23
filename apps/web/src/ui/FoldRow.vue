<script setup lang="ts">
import { nextTick, useTemplateRef, watch } from "vue";

// The last (or first) full-width row of a card that opens and closes more of it: the words on the left, the
// arrow on the right. Closing keeps it in view, since the rows above it go away.
const props = defineProps<{ open: boolean; controls: string }>();
const emit = defineEmits<{ toggle: [] }>();
const button = useTemplateRef<HTMLButtonElement>("button");
watch(
  () => props.open,
  async (open) => {
    if (open) return;
    await nextTick();
    const box = button.value?.getBoundingClientRect();
    if (box && (box.top < 0 || box.bottom > innerHeight))
      button.value?.scrollIntoView({ block: "nearest" });
  },
);
</script>

<template>
  <button
    ref="button"
    type="button"
    class="fold-row"
    :aria-expanded="open"
    :aria-controls="controls"
    @click="emit('toggle')"
  >
    <slot />
    <span class="arrow" aria-hidden="true">{{ open ? "▴" : "▾" }}</span>
  </button>
</template>

<style scoped>
.fold-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: var(--hit);
  padding: 0 16px;
  border: 0;
  background: none;
  color: inherit;
  font-size: 14px;
  text-align: start;
}
.fold-row:hover {
  background: var(--raise);
}
.fold-row:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: -2px;
}
.arrow {
  margin-inline-start: auto;
}
</style>
