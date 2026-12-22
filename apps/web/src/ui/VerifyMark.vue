<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { REGIONS } from "../entry";
import { useFormat } from "../format";
import type { Support } from "../support";
import InfoTip from "./InfoTip.vue";

// Lists mark only an unverified log (row: words, list: a button); the title also checks a verified one.
const props = defineProps<{
  support: Support;
  place: "row" | "list" | "title";
}>();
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
  <span v-if="!support.verified && place === 'row'" class="tag warn">{{
    t("home.unverified")
  }}</span>
  <InfoTip
    v-else-if="!support.verified || place === 'title'"
    :label="t(support.verified ? 'ui.verifiedWhy' : 'ui.unverifiedWhy')"
  >
    <template #trigger>
      <svg
        v-if="support.verified"
        class="ok"
        viewBox="0 0 20 20"
        aria-hidden="true"
      >
        <circle cx="10" cy="10" r="9" />
        <path d="m6 10.5 2.6 2.5L14 7.5" />
      </svg>
      <span v-else class="tag warn">{{ t("home.unverified") }}</span>
    </template>
    {{ why }}
  </InfoTip>
</template>

<style scoped>
.tag {
  border-color: color-mix(in srgb, currentColor 50%, var(--panel));
  font-weight: 400;
}
.ok {
  width: 20px;
  height: 20px;
  fill: color-mix(in srgb, var(--good) 16%, transparent);
  stroke: var(--good);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
