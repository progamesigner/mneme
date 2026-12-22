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
  <div class="section-title">
    <span class="diamond" aria-hidden="true"></span>
    <h2 :id="id">{{ title }}</h2>
    <slot name="tip" />
    <slot name="note" />
    <span class="rule" aria-hidden="true"></span>
    <slot v-if="slots.default" />
  </div>
</template>

<style scoped>
.section-title {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 28px;
}
.diamond {
  flex: none;
  width: 8px;
  height: 8px;
  background: var(--gold);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
h2 {
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.04em;
  white-space: nowrap;
}
.rule {
  flex: 1;
  min-width: 16px;
  height: 1px;
  background: var(--line);
}
</style>
