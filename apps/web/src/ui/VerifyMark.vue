<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { REGIONS } from "../entry";
import { useFormat } from "../format";
import type { Support } from "../support";
import InfoTip from "./InfoTip.vue";

// Whether the numbers of a log can be trusted: verified when its region, game version and plugin were checked
// against real logs. The (i) says which, or what is missing.
const props = defineProps<{ support: Support }>();
const { t } = useI18n();
const { list } = useFormat();
const regionText = (region: string | undefined) =>
  region === undefined
    ? t("notRecorded")
    : REGIONS.includes(region)
      ? t(`region.${region}`)
      : region;
const why = computed(() =>
  props.support.verified
    ? t("support.verified", {
        region: regionText(props.support.region),
        version: props.support.version,
      })
    : t("support.unverified", {
        list: list(props.support.missing.map((m) => t(`support.${m}`))),
      }),
);
</script>

<template>
  <span class="verify">
    <span class="tag" :class="support.verified ? 'good' : 'warn'">{{
      t(support.verified ? "home.verified" : "home.unverified")
    }}</span>
    <InfoTip :label="t('ui.verifyWhy')">{{ why }}</InfoTip>
  </span>
</template>

<style scoped>
.verify {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.tag {
  border-color: color-mix(in srgb, currentColor 50%, var(--panel));
  font-size: 13px;
  font-weight: 400;
}
</style>
