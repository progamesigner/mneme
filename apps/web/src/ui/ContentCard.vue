<script setup lang="ts">
// The panel every block of content sits in. A title row (title, tip, then actions at the end) is optional;
// flush drops the padding so a table or tab strip can run edge to edge.
withDefaults(
  defineProps<{
    title?: string | undefined;
    headingId?: string | undefined;
    flush?: boolean;
    tag?: string;
  }>(),
  { flush: false, tag: "section" },
);
const slots = defineSlots<{
  default?: () => unknown;
  tip?: () => unknown;
  actions?: () => unknown;
}>();
</script>

<template>
  <component
    :is="tag"
    class="card"
    :class="{ flush }"
    :aria-labelledby="title && headingId ? headingId : undefined"
  >
    <header v-if="title || slots.actions" class="head">
      <h2 v-if="title" :id="headingId">{{ title }}</h2>
      <slot name="tip" />
      <span class="grow"></span>
      <slot name="actions" />
    </header>
    <slot />
  </component>
</template>

<style scoped>
.card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  padding: 16px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
.flush {
  gap: 0;
  padding: 0;
  overflow: clip;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-height: 28px;
}
.flush > .head {
  padding: 12px 16px 0;
}
h2 {
  font-size: 15px;
  font-weight: 600;
}
.grow {
  flex: 1;
}
</style>
