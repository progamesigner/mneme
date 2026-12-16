<script setup lang="ts">
// The aether crystal and the MNEME wordmark, all in gold; hero adds the tagline under a larger mark.
withDefaults(defineProps<{ hero?: boolean; tagline?: string | undefined }>(), {
  hero: false,
});
</script>

<template>
  <span class="brand" :class="{ hero }">
    <svg
      aria-hidden="true"
      viewBox="0 0 16 26"
      :width="hero ? 30 : 15"
      :height="hero ? 48 : 24"
    >
      <path d="M8 1 15 10 8 25 1 10Z" />
      <path d="M1 10h14M8 1v24" />
    </svg>
    <span class="words">
      <span class="mark">MNEME</span>
      <span v-if="hero && tagline" class="tagline">{{ tagline }}</span>
    </span>
  </span>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  color: var(--text);
}
svg {
  flex: none;
  fill: none;
  stroke: var(--gold);
  stroke-width: 1.5;
  stroke-linejoin: round;
}
.words {
  display: grid;
}
.mark {
  font: 700 18px / 1 var(--logo);
  letter-spacing: 0.2em;
}
.hero {
  gap: 16px;
}
.hero .mark {
  color: var(--gold);
  font-size: clamp(32px, 6vw, 48px);
}
.tagline {
  margin-top: 8px;
  color: var(--muted);
  font-size: 15px;
  letter-spacing: 0.04em;
}
</style>
