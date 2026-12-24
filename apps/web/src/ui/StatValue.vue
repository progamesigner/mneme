<script setup lang="ts">
// One labeled number: plain in a header row. The ring slot sits before it.
// opens makes the whole cell a button that ends in ›, for a number with more behind it (deaths that happened).
withDefaults(
  defineProps<{
    label: string;
    value: string;
    sub?: string | undefined;
    large?: boolean;
    tone?: "good" | "hold" | "bad" | undefined;
    opens?: boolean;
  }>(),
  { large: false, opens: false },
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
    class="stat open across gap-12 shrinks"
    :class="{ large }"
    @click="emit('open')"
  >
    <slot name="ring" />
    <span class="text shrinks">
      <span class="label across muted">{{ label }}</span>
      <span class="value nowrap" :class="tone"
        ><slot name="value">{{ value }}</slot></span
      >
      <span v-if="sub" class="sub muted">{{ sub }}</span>
    </span>
    <span class="go muted section push" aria-hidden="true">›</span>
  </button>
  <div v-else class="stat across gap-12 shrinks" :class="{ large }">
    <slot name="ring" />
    <dl class="text shrinks">
      <dt class="label across muted">{{ label }}<slot name="tip" /></dt>
      <dd class="value nowrap" :class="tone">
        <slot name="value">{{ value }}</slot>
      </dd>
      <dd v-if="sub" class="sub muted">{{ sub }}</dd>
    </dl>
  </div>
</template>

<style scoped>
.open {
  min-height: var(--hit);
}
.open:hover {
  background: var(--raise);
}
.text {
  display: grid;
}
.label {
  gap: 2px;
  font-size: var(--fs-label);
}
.value {
  color: var(--tone, inherit);
  font: 700 var(--fs-section) / 1.3 var(--display);
}
.large .value {
  font-size: var(--fs-value);
}
.sub {
  font: 400 var(--fs-label) / 1.4 var(--font);
  white-space: normal;
}
</style>
