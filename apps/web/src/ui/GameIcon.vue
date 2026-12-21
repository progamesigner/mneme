<script setup lang="ts">
import { computed, ref, watch } from "vue";

// A decorative game icon beside its text, on a rounded placeholder tile while loading. Without an icon (offline, or
// none in the data) the tile shows the name's first character, so rows of skills still tell apart.
// CORS mode keeps cached responses readable (not opaque); no referrer, so XIVAPI sees only the icon path.
const props = withDefaults(
  defineProps<{
    src: string | undefined;
    name?: string | undefined;
    size?: number;
  }>(),
  { size: 20 },
);
const failed = ref(false);
watch(
  () => props.src,
  () => {
    failed.value = false;
  },
);
const shown = computed(() => props.src !== undefined && !failed.value);
// The first character as a whole code point, so a name starting outside the BMP is not cut in half.
const initial = computed(() => [...(props.name ?? "").trim()][0] ?? "");
</script>
<template>
  <span
    class="icon"
    :class="{ letter: !shown && initial }"
    :style="{ '--size': `${size}px` }"
    aria-hidden="true"
  >
    <img
      v-if="shown"
      :src="src"
      alt=""
      :width="size"
      :height="size"
      crossorigin="anonymous"
      referrerpolicy="no-referrer"
      loading="lazy"
      decoding="async"
      @error="failed = true"
    >
    <template v-else>{{ initial }}</template>
  </span>
</template>
<style scoped>
.icon {
  display: inline-grid;
  place-items: center;
  flex: none;
  width: var(--size);
  height: var(--size);
  overflow: hidden;
  border-radius: calc(var(--size) / 5);
  background: var(--hair);
  vertical-align: middle;
}
.letter {
  background: color-mix(in srgb, var(--accent) 22%, var(--raise));
  color: var(--text);
  font: 700 calc(var(--size) / 2) / 1 var(--font);
}
img {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
