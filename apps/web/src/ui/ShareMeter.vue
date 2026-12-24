<script setup lang="ts">
// A thin horizontal bar for one share (HP left, time held, damage share) with its text at the end.
withDefaults(
  defineProps<{
    value: number;
    tone?: "accent" | "muted" | "hold" | "bad" | "good";
    width?: string | undefined;
  }>(),
  { tone: "muted" },
);
defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <span class="meter shrinks">
    <span class="track grow" :style="{ width }" aria-hidden="true">
      <span
        :class="tone"
        :style="{ width: `${Math.min(1, Math.max(0, value)) * 100}%` }"
      ></span>
    </span>
    <span class="text nowrap"><slot /></span>
  </span>
</template>

<style scoped>
.meter {
  display: flex;
  align-items: center;
  gap: 8px;
}
.track {
  min-width: 48px;
  height: 6px;
  border-radius: 2px;
  background: var(--hair);
  overflow: hidden;
}
.track > span {
  display: block;
  height: 100%;
  border-radius: 2px;
  background: var(--muted);
}
.track > .accent {
  background: var(--accent);
}
.track > .hold {
  background: var(--hold);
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
}
.text:empty {
  display: none;
}
</style>
