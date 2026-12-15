<script setup lang="ts">
// A named, keyboard-focusable box that scrolls a wide table sideways inside the page.
defineProps<{ label: string }>();
</script>

<template>
  <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: Safari does not focus scrollers -->
  <section class="scroll" tabindex="0" :aria-label="label"><slot /></section>
</template>

<style scoped>
.scroll {
  overflow-x: auto;
  background: var(--panel);
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
}
</style>
