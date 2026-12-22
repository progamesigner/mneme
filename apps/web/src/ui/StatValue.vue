<script setup lang="ts">
// One labeled number: plain in a header row, or a raised tile inside a card. The ring slot sits before it.
// opens makes the whole cell a button that ends in ›, for a number with more behind it (deaths that happened).
withDefaults(
  defineProps<{
    label: string;
    value: string;
    sub?: string | undefined;
    tile?: boolean;
    large?: boolean;
    tone?: "good" | "hold" | "bad" | undefined;
    opens?: boolean;
  }>(),
  { tile: false, large: false, opens: false },
);
const emit = defineEmits<{ open: [] }>();
defineSlots<{
  ring?: () => unknown;
  tip?: () => unknown;
  value?: () => unknown;
}>();
</script>

<template>
  <button
    v-if="opens"
    type="button"
    class="stat open"
    :class="{ tile, large }"
    @click="emit('open')"
  >
    <slot name="ring" />
    <span class="text">
      <span class="label">{{ label }}</span>
      <span class="value" :class="tone"
        ><slot name="value">{{ value }}</slot></span
      >
      <span v-if="sub" class="sub">{{ sub }}</span>
    </span>
    <span class="go" aria-hidden="true">›</span>
  </button>
  <div v-else class="stat" :class="{ tile, large }">
    <slot name="ring" />
    <dl class="text">
      <dt class="label">{{ label }}<slot name="tip" /></dt>
      <dd class="value" :class="tone">
        <slot name="value">{{ value }}</slot>
      </dd>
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
.open {
  min-height: var(--hit);
  border-radius: 8px;
  text-align: start;
}
.open:hover {
  background: var(--raise);
}
.tile {
  padding: 10px 12px;
  background: var(--raise);
  border-radius: 8px;
}
.open.tile:hover {
  background: var(--select);
}
.text {
  display: grid;
  margin: 0;
  min-width: 0;
}
.label {
  display: flex;
  align-items: center;
  gap: 2px;
  color: var(--muted);
  font-size: var(--fs-label);
  white-space: nowrap;
}
.value {
  margin: 0;
  font: 700 18px / 1.3 var(--display);
  white-space: nowrap;
}
.large .value {
  font-size: var(--fs-value);
}
.tile .value {
  font-size: 20px;
}
.sub {
  margin: 0;
  color: var(--muted);
  font: 400 var(--fs-label) / 1.4 var(--font);
  white-space: normal;
}
.go {
  margin-inline-start: auto;
  color: var(--muted);
  font-size: 18px;
}
.good {
  color: var(--good);
}
.hold {
  color: var(--hold);
}
.bad {
  color: var(--bad);
}
</style>
