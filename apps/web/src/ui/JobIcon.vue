<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { jobIcon } from "../icons";
import { roleOf } from "../roles";

// A job's game icon on a tile tinted with its role color; the abbreviation shows while the icon loads or is missing.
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
      :width="size"
      :height="size"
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
  --role: var(--dps);
  display: inline-grid;
  flex: none;
  place-items: center;
  width: var(--size);
  height: var(--size);
  overflow: hidden;
  border-radius: calc(var(--size) / 4.5);
  background: color-mix(in srgb, var(--role) 18%, var(--raise));
  color: var(--role);
  font: 700 calc(var(--size) / 3.2) / 1 var(--font);
  letter-spacing: 0;
}
img {
  width: 100%;
  height: 100%;
}
.tank {
  --role: var(--tank);
}
.healer {
  --role: var(--healer);
}
</style>
