<script setup lang="ts">
import { useI18n } from "vue-i18n";
import ToggleSwitch from "../ui/ToggleSwitch.vue";

// Buff switches stay in place so the row never jumps; off and disabled where moot, choices kept.
defineProps<{ active: boolean; canSplit: boolean }>();
const show = defineModel<boolean>("show", { required: true });
const split = defineModel<boolean>("split", { required: true });
const { t } = useI18n();
</script>

<template>
  <span class="buff-switches">
    <ToggleSwitch
      :model-value="active && show"
      :disabled="!active"
      :label="t('members.buffs')"
      @update:model-value="show = $event"
    />
    <ToggleSwitch
      v-if="canSplit"
      :model-value="active && show && split"
      :disabled="!(active && show)"
      :label="t('members.splitIds')"
      @update:model-value="split = $event"
    />
  </span>
</template>

<style scoped>
.buff-switches {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
}
.buff-switches :deep(input:disabled + span) {
  color: var(--muted);
}
</style>
