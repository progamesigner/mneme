<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useStale } from "../stale";

// Marks a pull computed by an older analysis version, next to pulls computed by the current one.
const props = defineProps<{ file: number }>();
const { t } = useI18n();
const staleOf = useStale();
const version = computed(() => staleOf(props.file));
</script>

<template>
  <span v-if="version !== undefined" class="tag warn stale">{{
    t("stale.mark", { v: version })
  }}</span>
</template>

<style scoped>
.stale {
  margin-inline-start: 6px;
  white-space: nowrap;
}
</style>
