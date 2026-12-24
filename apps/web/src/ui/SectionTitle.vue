<script setup lang="ts">
// A section heading drawn like a game window's title bar: gold diamond, title, hairline; actions sit at the end.
defineProps<{ id?: string; title: string }>();
const slots = defineSlots<{
  default?: () => unknown;
  tip?: () => unknown;
  note?: () => unknown;
}>();
</script>

<template>
  <div class="section-title across gap-12">
    <span class="diamond" aria-hidden="true"></span>
    <h2 :id="id">{{ title }}</h2>
    <slot name="tip" />
    <slot name="note" />
    <span class="rule grow" aria-hidden="true"></span>
    <slot v-if="slots.default" />
  </div>
</template>

<style scoped>
.section-title {
  min-height: 28px;
}
h2 {
  font-size: var(--fs-section);
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.rule {
  min-width: 16px;
  height: 1px;
  background: var(--line);
}
</style>
