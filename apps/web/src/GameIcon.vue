<script setup lang="ts">
import { ref, watch } from "vue";

// A decorative game icon beside its text; hidden when missing or not loaded (offline and never cached).
// CORS mode keeps cached responses readable (not opaque); no referrer, so XIVAPI sees only the icon path.
const props = defineProps<{ src: string | undefined; size?: number }>();
const failed = ref(false);
watch(
  () => props.src,
  () => {
    failed.value = false;
  },
);
</script>
<template>
  <img
    v-if="src && !failed"
    class="icon"
    :src="src"
    alt=""
    :width="size ?? 20"
    :height="size ?? 20"
    crossorigin="anonymous"
    referrerpolicy="no-referrer"
    loading="lazy"
    decoding="async"
    @error="failed = true"
  >
</template>
<style scoped>
.icon {
  flex: none;
  vertical-align: middle;
  margin-right: 4px;
  border-radius: 3px;
}
</style>
