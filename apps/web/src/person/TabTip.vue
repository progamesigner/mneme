<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { LATE_MS, LATE_START_MS } from "../burst";
import { useFormat } from "../format";
import { MIN_GCD_INTERVALS } from "../gcd";
import type { PersonalAnalysis } from "../personal";
import InfoTip from "../ui/InfoTip.vue";

// The one explanation in the person page's tab row: what the current tab checks, in short titled parts.
// Tabs without a page-wide explanation show none; a part's own explanation stays beside its title.
const props = defineProps<{ tab: string; analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { seconds } = useFormat();
type Part = { title: string; text: string };
const part = (key: string, params: Record<string, unknown> = {}): Part => ({
  title: t(`${key}.title`),
  text: t(`${key}.text`, params),
});
// This pull's own figures behind the rotation numbers.
const pullFacts = computed(() => {
  const i = props.analysis.idle;
  if (!i) return "";
  // The estimate itself is on the GCD tile; only a missing one needs saying.
  return [
    i.estimateMs === undefined
      ? t("idle.noEstimate", { min: MIN_GCD_INTERVALS })
      : "",
    i.skipped > 0 ? t("idle.skipped", { n: i.skipped }, i.skipped) : "",
    i.downtimeMs > 0 ? t("idle.downtime", { time: seconds(i.downtimeMs) }) : "",
  ].join("");
});
const tip = computed(() => {
  if (props.tab === "burst")
    return {
      label: t("person.burstTip"),
      parts: [
        part("burst.basis.what"),
        part("burst.basis.late", { s: LATE_START_MS / 1000 }),
        part("burst.basis.cooling"),
        part("burst.basis.skipped", { s: LATE_MS / 1000 }),
        part("burst.basis.source"),
      ],
      method: true,
    };
  if (props.tab === "rotation") {
    const parts = ["idle", "gcd", "weave"].map((k) =>
      part(`person.rotationBasis.${k}`),
    );
    if (pullFacts.value)
      parts.push({
        title: t("person.rotationBasis.pull.title"),
        text: pullFacts.value,
      });
    return { label: t("person.rotationTip"), parts, method: false };
  }
  return undefined;
});
</script>

<template>
  <InfoTip v-if="tip" :label="tip.label">
    <span v-for="p in tip.parts" :key="p.title" class="part">
      <strong>{{ p.title }}</strong>
      {{ p.text }}
    </span>
    <a v-if="tip.method" class="part" href="#method">{{ t("home.method") }}</a>
  </InfoTip>
</template>

<style scoped>
.part {
  display: block;
}
.part + .part {
  margin-top: 8px;
}
strong {
  display: block;
}
</style>
