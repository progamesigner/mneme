<script setup lang="ts">
// A thin horizontal bar for one share (HP left, time held, damage share) with its text at the end.
withDefaults(
  defineProps<{
    value: number;
    tone?: "accent" | "muted" | "warn" | "bad" | "good";
    width?: string | undefined;
  }>(),
  { tone: "muted" },
);
defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <span class="meter">
    <span class="track" :style="{ width }" aria-hidden="true">
      <span
        :class="tone"
        :style="{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }"
      ></span>
    </span>
    <span class="text"><slot /></span>
  </span>
</template>

<style scoped>
.meter {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.track {
  flex: 1;
  min-width: 48px;
  height: 6px;
  border-radius: 3px;
  background: var(--hair);
  overflow: hidden;
}
.track > span {
  display: block;
  height: 100%;
  border-radius: 3px;
  background: var(--muted);
}
.track > .accent {
  background: var(--accent);
}
.track > .warn {
  background: var(--warn);
}
.track > .bad {
  background: var(--bad);
}
.track > .good {
  background: var(--good);
}
.text {
  min-width: 3.2em;
  text-align: end;
  white-space: nowrap;
}
.text:empty {
  display: none;
}
</style>
