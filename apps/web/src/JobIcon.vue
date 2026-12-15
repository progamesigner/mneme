<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { jobIcon } from "./icons";
import { roleOf } from "./roles";

// A job's game icon in a frame of its role color; the abbreviation shows when the icon is missing.
const props = withDefaults(
  defineProps<{ abbreviation: string; size?: number }>(),
  { size: 28 },
);
const failed = ref(false);
watch(
  () => props.abbreviation,
  () => {
    failed.value = false;
  },
);
const src = computed(() => jobIcon(props.abbreviation));
</script>

<template>
  <span
    class="job"
    :class="roleOf(abbreviation)"
    :style="{ '--size': `${size}px` }"
    aria-hidden="true"
  >
    <img
      v-if="src && !failed"
      :src="src"
      alt=""
      :width="size - 6"
      :height="size - 6"
      crossorigin="anonymous"
      referrerpolicy="no-referrer"
      loading="lazy"
      decoding="async"
      @error="failed = true"
    >
    <template v-else>{{
      abbreviation === "unknown" ? "?" : abbreviation
    }}</template>
  </span>
</template>

<style scoped>
.job {
  display: inline-grid;
  flex: none;
  place-items: center;
  width: var(--size);
  height: var(--size);
  border: 1px solid currentColor;
  border-radius: 6px;
  background: var(--raise);
  font: 700 calc(var(--size) / 3.2) / 1 var(--font);
  letter-spacing: 0;
}
.tank {
  color: var(--tank);
}
.healer {
  color: var(--healer);
}
.dps {
  color: var(--dps);
}
</style>
