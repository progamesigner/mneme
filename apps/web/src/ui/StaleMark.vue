<script setup lang="ts">
import { computed } from "vue";
import { useStale } from "../stale";
import StaleTip from "./StaleTip.vue";

// Marks a pull computed by an older analysis version, next to pulls computed by the current one.
const props = defineProps<{ file: number }>();
const staleOf = useStale();
const version = computed(() => staleOf(props.file));
</script>

<template>
  <StaleTip v-if="version !== undefined" :v="version" look="tag" />
</template>
