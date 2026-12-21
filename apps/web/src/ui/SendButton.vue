<script setup lang="ts">
// Every button that sends data away from this device looks the same: a cloud with an arrow up. Pressing it first
// shows what would be sent and where; sending takes a second press. iconOnly keeps the words for screen readers.
withDefaults(defineProps<{ label: string; iconOnly?: boolean }>(), {
  iconOnly: false,
});
</script>

<template>
  <button
    type="button"
    class="btn send"
    :class="{ only: iconOnly }"
    :aria-label="iconOnly ? label : undefined"
  >
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5" />
      <path d="M12 12v8" />
      <path d="m9 15 3-3 3 3" />
    </svg>
    <template v-if="!iconOnly">{{ label }}</template>
  </button>
</template>

<style scoped>
.send {
  min-height: var(--hit);
  border: 1.5px solid var(--accent);
  color: var(--accent);
  font-weight: 600;
}
.send:hover:not(:disabled) {
  border-color: var(--accent);
  background: var(--soft);
}
.only {
  width: var(--hit);
  padding: 0;
}
svg {
  flex: none;
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
