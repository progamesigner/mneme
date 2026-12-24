<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { MIN_LEVEL } from "../level";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import DataTable from "../ui/DataTable.vue";
import NotLogged from "../ui/NotLogged.vue";
import SectionHead from "../ui/SectionHead.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePartTips } from "./part-tips";

// The member's rebuilt job gauges: generated, spent and overcapped, with when it overcapped. The log has no gauge
// values, so every amount is an estimate from the casts.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { jobName } = useFormat();

const { review } = usePull();
const MAX_TIMES = 4;
const tips = usePartTips();
const tip = computed(() => {
  const tracks = props.analysis.gauges?.tracks ?? [];
  return tips.gauge(
    tracks.some((k) => k.timer),
    tracks.some((k) => !k.timer && k.shortfall > 0),
  );
});
const columns = computed(() => [
  { key: "name", label: t("person.gauge") },
  { key: "generated", label: t("person.generated"), num: true },
  { key: "spent", label: t("person.spent"), num: true },
  { key: "wasted", label: t("person.wasted"), num: true },
  { key: "times", label: t("person.wasteTimes") },
]);
const view = computed(() => {
  const g = props.analysis.gauges;
  if (!g) return undefined;
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, {
        level: g.missing.level,
        min: MIN_LEVEL,
        job: jobName(props.analysis.row.abbreviation),
        from: g.missing.from,
      }),
    rows: g.tracks.map((track) => {
      const s = (x: number) =>
        track.timer ? t("seconds", { s: Math.round(x / 1000) }) : n(x);
      const down = Math.round(
        track.down.reduce((a, [x, y]) => a + y - x, 0) / 1000,
      );
      return {
        key: track.key,
        name: t(`gauge.${track.key}`),
        cells: {
          generated: { text: s(track.generated), estimate: true },
          spent: track.timer ? "—" : { text: s(track.spent), estimate: true },
          wasted: {
            text: s(track.wasted),
            estimate: true,
            tone: track.wasted > 0 ? "over" : undefined,
          },
        },
        times: track.wastes.slice(0, MAX_TIMES).map(([at]) => at),
        more: Math.max(0, track.wastes.length - MAX_TIMES),
        note: track.timer
          ? t(
              "gaugeTable.down",
              { n: track.down.length, s: down },
              track.down.length,
            )
          : track.shortfall > 0
            ? t("gaugeTable.shortfall", { n: n(track.shortfall) })
            : "",
      };
    }),
  };
});
</script>

<template>
  <section class="gauges" aria-labelledby="gauge-title">
    <SectionHead
      id="gauge-title"
      :tip-label="view ? t('person.gaugeTip') : undefined"
      :parts="tip"
      >{{
        t("person.gaugeTitle")
      }}</SectionHead
    >
    <p v-if="!view" class="note">{{ t("person.noGauge") }}</p>
    <template v-else>
      <DataTable
        v-if="view.rows.length"
        :label="t('person.gaugeTitle')"
        :columns="columns"
        :rows="view.rows"
      >
        <template #name="{ row }">
          {{ row.name }}
          <small v-if="row.note">{{ row.note }}</small>
        </template>
        <template #times="{ row }">
          <span v-if="row.times.length" class="time-list">
            <TimeButton
              v-for="at in row.times"
              :key="at"
              :from-ms="at"
              precise
              @pick="
                review(analysis.row.player, {
                  fromMs: at - 5000,
                  toMs: at + 5000,
                })
              "
            />
            <span v-if="row.more" class="muted">+{{ row.more }}</span>
          </span>
          <span v-else class="muted">—</span>
        </template>
      </DataTable>
      <p v-if="view.missing" class="note">
        <NotLogged :reason="view.missing" />
      </p>
    </template>
  </section>
</template>

<style scoped>
.gauges {
  display: grid;
  gap: 8px;
}
.gauges :deep(.over) {
  color: var(--hold);
  font-weight: 700;
}
</style>
