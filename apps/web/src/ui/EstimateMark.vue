<script setup lang="ts">
import { useI18n } from "vue-i18n";

// An estimated value: a dashed frame and 估, the one look the site gives an estimate. The dashed frame means
// nothing else anywhere. Screen readers hear that it is an estimate.
defineSlots<{ default: () => unknown }>();
const { t } = useI18n();
</script>

<template>
  <span class="estimate nowrap">
    <span class="value"><slot /></span>
    <span class="mark label" aria-hidden="true">{{
      t("ui.estimateMark")
    }}</span>
    <span class="visually-hidden">{{ t("ui.estimated") }}</span>
  </span>
</template>

<style scoped>
.estimate {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}
.value {
  padding: 0 8px;
  border: 1.5px dashed var(--warn);
  border-radius: var(--r-in);
}
.mark {
  color: var(--warn);
  font-weight: 700;
}
</style>
