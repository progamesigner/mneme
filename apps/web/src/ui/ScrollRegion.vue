<script setup lang="ts">
// A named, keyboard-focusable box that scrolls a wide table sideways inside its card.
defineProps<{ label: string }>();
</script>

<template>
  <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: Safari does not focus scrollers -->
  <section class="scroll" tabindex="0" :aria-label="label"><slot /></section>
</template>

<style scoped>
/* relative: hidden labels inside are positioned here, not past the page edge. */
.scroll {
  position: relative;
  overflow-x: auto;
  min-width: 0;
}
</style>
