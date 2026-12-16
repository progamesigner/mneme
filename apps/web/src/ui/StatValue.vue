<script setup lang="ts">
// One labeled number: plain in a header row, or a raised tile inside a card. The ring slot sits before it.
withDefaults(
  defineProps<{
    label: string;
    value: string;
    sub?: string | undefined;
    tile?: boolean;
    large?: boolean;
    tone?: "good" | "warn" | "bad" | undefined;
  }>(),
  { tile: false, large: false },
);
defineSlots<{
  ring?: () => unknown;
  tip?: () => unknown;
}>();
</script>

<template>
  <div class="stat" :class="{ tile, large }">
    <slot name="ring" />
    <dl>
      <dt>{{ label }}<slot name="tip" /></dt>
      <dd :class="tone">{{ value }}</dd>
      <dd v-if="sub" class="sub">{{ sub }}</dd>
    </dl>
  </div>
</template>

<style scoped>
.stat {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.tile {
  padding: 10px 12px;
  background: var(--raise);
  border-radius: 8px;
}
dl {
  display: grid;
  margin: 0;
  min-width: 0;
}
dt {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
}
dd {
  margin: 0;
  font: 700 18px / 1.3 var(--display);
  white-space: nowrap;
}
.large dd {
  font-size: 22px;
}
.tile dd {
  font-size: 20px;
}
dd.sub {
  color: var(--muted);
  font: 400 12px / 1.4 var(--font);
  white-space: normal;
}
.good {
  color: var(--good);
}
.warn {
  color: var(--warn);
}
.bad {
  color: var(--bad);
}
</style>
