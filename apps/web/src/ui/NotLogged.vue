<script setup lang="ts">
import { useI18n } from "vue-i18n";
import InfoTip from "./InfoTip.vue";

// What the log does not show, in place of a value: never a guess. reason says why, behind an (i).
defineProps<{ reason?: string | undefined }>();
const { t } = useI18n();
</script>

<template>
  <span class="not-logged">
    {{ t("ui.notLogged") }}
    <InfoTip v-if="reason" :label="t('ui.notLoggedWhy')">{{ reason }}</InfoTip>
  </span>
</template>

<style scoped>
.not-logged {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 1px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--raise);
  color: var(--muted);
  font-size: var(--fs-label);
  white-space: nowrap;
}
</style>
