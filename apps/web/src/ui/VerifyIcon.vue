<script setup lang="ts">
import type { SupportLevel } from "../support";

// A check in a ring; the ring is dashed while no real log confirmed it. A warning triangle when neither was checked.
defineProps<{ level: SupportLevel }>();
</script>

<template>
  <svg viewBox="0 0 20 20" aria-hidden="true">
    <path v-if="level === 'unverified'" d="M10 3 18 17H2ZM10 8v4M10 14.5v.1" />
    <template v-else>
      <circle
        cx="10"
        cy="10"
        r="8"
        :stroke-dasharray="level === 'supported' ? '3.2 3.08' : undefined"
      />
      <path d="m6.5 10.3 2.4 2.4 4.6-5" />
    </template>
  </svg>
</template>

<style scoped>
svg {
  width: 18px;
  height: 18px;
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
