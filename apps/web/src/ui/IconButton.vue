<script setup lang="ts">
// An icon-only button: bare at rest, a round backing on hover, focus and press; delete turns it red.
defineProps<{ label: string; tone?: "delete" | undefined }>();
</script>

<template>
  <button type="button" class="icon-button" :class="tone" :aria-label="label">
    <slot />
  </button>
</template>

<style scoped>
.icon-button {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--hit);
  height: var(--hit);
  color: var(--muted);
  position: relative;
  -webkit-tap-highlight-color: transparent;
}
.icon-button::before {
  content: "";
  position: absolute;
  inset: 3px;
  border-radius: 50%;
  background: transparent;
}
.icon-button:focus-visible {
  outline-offset: -1px;
  border-radius: 50%;
}
.icon-button:is(:hover, :focus-visible, :active):not(:disabled) {
  color: var(--text);
}
.icon-button:is(:hover, :focus-visible):not(:disabled)::before {
  background: var(--raise);
}
/* A touch screen has no hover, so a press shows the backing too, a shade stronger. */
.icon-button:active:not(:disabled)::before {
  background: var(--line);
}
.delete:is(:hover, :focus-visible, :active):not(:disabled) {
  color: var(--bad);
}
.delete:is(:hover, :focus-visible):not(:disabled)::before {
  background: var(--badsoft);
}
.delete:active:not(:disabled)::before {
  background: color-mix(in srgb, var(--bad) 28%, var(--badsoft));
}
.icon-button :deep(svg) {
  position: relative;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.icon-button :deep(.fill) {
  fill: currentColor;
  stroke: none;
}
</style>
