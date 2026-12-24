<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { hasShareSheet, openShareSheet } from "../share-sheet";
import CopyButton from "./CopyButton.vue";

// A link's two ways out: the system share menu, where the browser has one, and copying it. Small unless regular.
const props = defineProps<{ link: string; regular?: boolean }>();
const { t } = useI18n();
const sheet = hasShareSheet();
const copier = ref<InstanceType<typeof CopyButton>>();
const refused = ref(false);
let timer: ReturnType<typeof setTimeout> | undefined;
async function share() {
  clearTimeout(timer);
  refused.value = (await openShareSheet(props.link)) === "refused";
  if (refused.value)
    timer = setTimeout(() => {
      refused.value = false;
    }, 5000);
}
onBeforeUnmount(() => clearTimeout(timer));
// For a button elsewhere that chose the action before the link existed.
function run(action: "share" | "copy") {
  if (action === "share" && sheet) return share();
  return copier.value?.copy();
}
defineExpose({ run });
</script>

<template>
  <span class="actions">
    <CopyButton ref="copier" :text="link" :regular="regular" />
    <button
      v-if="sheet"
      type="button"
      class="btn"
      :class="{ small: !regular }"
      @click="share"
    >
      {{ t("share.button") }}
    </button>
    <span class="result" role="status">{{
      refused ? t("share.sheetRefused") : ""
    }}</span>
  </span>
</template>

<style scoped>
.actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.result:not(:empty) {
  color: var(--muted);
  font-size: var(--fs-label);
}
</style>
