<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { REGIONS } from "../entry";
import { useFormat } from "../format";
import type { Support } from "../support";
import MarkTip from "./MarkTip.vue";
import VerifyIcon from "./VerifyIcon.vue";

// An icon that says why: lists mark only a log that is not verified; the title also checks a verified one.
const props = defineProps<{
  support: Support;
  place: "list" | "title";
}>();
const TONES = {
  verified: "good",
  supported: undefined,
  unverified: "warn",
} as const;
const { t } = useI18n();
const { list } = useFormat();
const regionText = (region: string | undefined) =>
  region === undefined
    ? t("notRecorded")
    : REGIONS.includes(region)
      ? t(`region.${region}`)
      : region;
const why = computed(() =>
  props.support.level === "unverified"
    ? t("support.unverified", {
        list: list(props.support.missing.map((m) => t(`support.${m}`))),
      })
    : t(`support.${props.support.level}`, {
        region: regionText(props.support.region),
        version: props.support.version,
      }),
);
</script>

<template>
  <MarkTip
    v-if="support.level !== 'verified' || place === 'title'"
    :label="t(`ui.${support.level}Why`)"
    :tone="TONES[support.level]"
  >
    <template #icon><VerifyIcon :level="support.level" /></template>
    {{ why }}
  </MarkTip>
</template>
