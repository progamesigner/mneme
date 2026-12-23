<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import type { MyShare } from "./my-shares";
import type { SharingProblem } from "./share-flow";
import ConfirmDialog from "./ui/ConfirmDialog.vue";
import InfoTip from "./ui/InfoTip.vue";

const props = defineProps<{
  shares: readonly MyShare[];
  status: "loading" | "ready" | "unavailable";
  clear: () => Promise<{ failed: number; problem: SharingProblem | undefined }>;
}>();
const { t } = useI18n();
const busy = ref(false);
const problem = ref<{ failed: number; reason: string }>();
const confirm = ref<InstanceType<typeof ConfirmDialog>>();

const ask = () => confirm.value?.ask();
const clear = async () => {
  busy.value = true;
  problem.value = undefined;
  const result = await props.clear();
  if (result.failed > 0)
    problem.value = {
      failed: result.failed,
      reason: t(`shareError.${result.problem ?? "failed"}`),
    };
  busy.value = false;
};
</script>

<template>
  <InfoTip :label="t('myShares.heading')" end>
    {{ t("myShares.note") }}
  </InfoTip>
  <button
    type="button"
    class="btn tool"
    :disabled="busy || shares.length === 0 || status !== 'ready'"
    @click="ask"
  >
    {{ t("myShares.deleteAll") }}
  </button>
  <span v-if="problem" class="tool-problem" role="alert">
    {{
      t(
        "myShares.failedAll",
        { n: problem.failed, reason: problem.reason },
        problem.failed,
      )
    }}
  </span>
  <ConfirmDialog
    ref="confirm"
    :body="t('myShares.confirmAll', { n: shares.length }, shares.length)"
    :confirm="t('myShares.deleteAll')"
    :cancel="t('myShares.cancel')"
    @confirm="clear"
  />
</template>

<style scoped>
.tool-problem {
  max-width: 260px;
  color: var(--bad);
  font-size: 12px;
}
</style>
