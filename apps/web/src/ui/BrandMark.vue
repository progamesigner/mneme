<script setup lang="ts">
// The wordmark: MNEME in gold capitals.
</script>

<template>
  <span class="brand">MNEME</span>
</template>

<style scoped>
.brand {
  color: var(--gold);
  font: 700 18px / 1 var(--logo);
  letter-spacing: 0.18em;
}
@media (width < 720px) {
  .brand {
    font-size: 16px;
  }
}
</style>
