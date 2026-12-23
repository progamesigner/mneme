<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { MemberMetric } from "../team";
import { clock } from "../timeline";

// What the members table counts while a range is chosen on the timeline, shown in the tab row: only DPS can be
// counted over a part of the pull; the other scales say they cover all of it.
const props = defineProps<{
  metric: MemberMetric;
  range: readonly [number, number] | undefined;
}>();
const { t } = useI18n();
const text = computed(() => {
  const r = props.range;
  if (!r) return undefined;
  return props.metric === "dps"
    ? t("members.onlyRange", { range: `${clock(r[0])}–${clock(r[1])}` })
    : t("members.wholePull");
});
</script>

<template>
  <span
    v-if="text"
    class="tool-lead scope"
    :class="{ ranged: metric === 'dps' }"
    >{{
      text
    }}</span
  >
</template>

<style scoped>
.scope {
  color: var(--muted);
  font-size: 13px;
}
.scope.ranged {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}
</style>
