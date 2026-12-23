<script setup lang="ts">
import InfoTip from "./InfoTip.vue";

// An icon in a line of text that opens a short explanation; tone colours the icon.
defineProps<{ label: string; tone?: "good" | "warn" | undefined }>();
</script>

<template>
  <span class="mark-tip" :class="tone">
    <InfoTip :label="label">
      <template #trigger><slot name="icon" /></template>
      <slot />
    </InfoTip>
  </span>
</template>

<style scoped>
/* Above a row's stretched link, so pressing the mark never opens the report. */
.mark-tip {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  flex: none;
  color: var(--muted);
}
/* As tall as the text beside it; the button keeps its full hit area around it. */
.mark-tip,
.mark-tip :deep(.custom) {
  height: 1lh;
  min-height: 0;
}
.good {
  color: var(--good);
}
.warn {
  color: var(--warn);
}
.mark-tip:hover:not(.good, .warn) {
  color: var(--text);
}
</style>
