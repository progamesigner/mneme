<script setup lang="ts">
// The aether crystal and the MNEME wordmark, both in gold.
</script>

<template>
  <span class="brand">
    <svg aria-hidden="true" viewBox="0 0 16 26" width="15" height="24">
      <path d="M8 1 15 10 8 25 1 10Z" />
      <path d="M1 10h14M8 1v24" />
    </svg>
    <span class="mark">MNEME</span>
  </span>
</template>

<style scoped>
.brand {
  display: inline-flex;
  align-items: center;
  gap: 12px;
  color: var(--gold);
}
svg {
  flex: none;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linejoin: round;
}
.mark {
  font: 700 var(--fs-section) / 1 var(--logo);
  letter-spacing: 0.18em;
}
@media (width < 720px) {
  .brand {
    gap: 8px;
  }
  .mark {
    font-size: var(--fs-section);
  }
}
</style>
