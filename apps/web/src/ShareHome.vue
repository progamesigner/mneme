<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { OpenedShare, SharingProblem } from "./share-flow";
import StatusCard from "./ui/StatusCard.vue";

// A share link's page before its report shows: opening, or why it cannot be opened and what to try. Once open, the
// report shows in the same pages the sharer saw, read-only, under ShareBanner.
export type ViewerState =
  | { status: "loading" }
  | { status: "error"; problem: SharingProblem }
  | { status: "ready"; share: OpenedShare };

defineProps<{ state: ViewerState }>();
const emit = defineEmits<{ retry: [] }>();
const { t } = useI18n();
const reload = () => location.reload();
</script>

<template>
  <div class="viewer">
    <StatusCard
      v-if="state.status === 'error'"
      tone="bad"
      :title="t('viewer.failed')"
      :body="t(`shareError.${state.problem}`)"
    >
      <button
        v-if="state.problem === 'newer'"
        type="button"
        class="btn primary"
        @click="reload"
      >
        {{ t("viewer.reload") }}
      </button>
      <button
        v-else-if="state.problem === 'offline' || state.problem === 'failed'"
        type="button"
        class="btn primary"
        @click="emit('retry')"
      >
        {{ t("share.retry") }}
      </button>
      <a class="btn" href="/">{{ t("viewer.tryOwn") }}</a>
    </StatusCard>
    <StatusCard v-else tone="quiet" :title="t('viewer.loading')" />
  </div>
</template>

<style scoped>
.viewer {
  max-width: 640px;
  margin: clamp(16px, 8dvh, 80px) auto 0;
}
</style>
