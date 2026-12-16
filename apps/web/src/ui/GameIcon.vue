<script setup lang="ts">
import { ref, watch } from "vue";

// A decorative game icon beside its text, on a rounded placeholder tile while loading or when missing (offline).
// CORS mode keeps cached responses readable (not opaque); no referrer, so XIVAPI sees only the icon path.
const props = withDefaults(
  defineProps<{ src: string | undefined; size?: number }>(),
  { size: 20 },
);
const failed = ref(false);
watch(
  () => props.src,
  () => {
    failed.value = false;
  },
);
</script>
<template>
  <span class="icon" :style="{ '--size': `${size}px` }" aria-hidden="true">
    <img
      v-if="src && !failed"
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
  </span>
</template>
<style scoped>
.icon {
  display: inline-block;
  flex: none;
  width: var(--size);
  height: var(--size);
  overflow: hidden;
  border-radius: calc(var(--size) / 5);
  background: var(--hair);
  vertical-align: middle;
}
img {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
