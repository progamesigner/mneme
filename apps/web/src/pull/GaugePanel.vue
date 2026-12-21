<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import ContentCard from "../ui/ContentCard.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import { usePull } from "./context";

// The member's rebuilt job gauges: generated, spent and overcapped, with when it overcapped.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed } = useFormat();
const { review } = usePull();
const MAX_TIMES = 4;
const view = computed(() => {
  const g = props.analysis.gauges;
  if (!g) return undefined;
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level }),
    rows: g.tracks.map((track) => {
      const s = (x: number) =>
        track.timer ? t("seconds", { s: Math.round(x / 1000) }) : n(x);
      const down = Math.round(
        track.down.reduce((a, [x, y]) => a + y - x, 0) / 1000,
      );
      return {
        key: track.key,
        name: t(`gauge.${track.key}`),
        generated: s(track.generated),
        spent: track.timer ? "—" : s(track.spent),
        wasted: s(track.wasted),
        over: track.wasted > 0,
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
  <ContentCard :title="t('person.gaugeTitle')" heading-id="gauge-title">
    <template #tip>
      <InfoTip v-if="view" :label="t('person.gaugeTip')">
        {{ t("person.gaugeBasis") }} {{ t("person.gaugeNext") }}
      </InfoTip>
    </template>
    <p v-if="!view" class="note">{{ t("person.noGauge") }}</p>
    <template v-else>
      <ScrollRegion
        cards
        v-if="view.rows.length"
        :label="t('person.gaugeTitle')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("person.gauge") }}</th>
              <th scope="col" class="num">{{ t("person.generated") }}</th>
              <th scope="col" class="num">{{ t("person.spent") }}</th>
              <th scope="col" class="num">{{ t("person.wasted") }}</th>
              <th scope="col">{{ t("person.wasteTimes") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="g in view.rows" :key="g.key">
              <th scope="row">
                {{ g.name }}
                <small v-if="g.note">{{ g.note }}</small>
              </th>
              <td :data-label="t('person.generated')" class="num">
                {{ g.generated }}
              </td>
              <td :data-label="t('person.spent')" class="num">{{ g.spent }}</td>
              <td
                :data-label="t('person.wasted')"
                class="num"
                :class="{ over: g.over }"
              >
                {{ g.wasted }}
              </td>
              <td :data-label="t('person.wasteTimes')">
                <span v-if="g.times.length" class="times">
                  <button
                    v-for="at in g.times"
                    :key="at"
                    type="button"
                    class="time"
                    :aria-label="t('events.jump', { at: elapsed(at) })"
                    @click="
                      review(analysis.row.player, {
                        fromMs: at - 5000,
                        toMs: at + 5000,
                      })
                    "
                  >
                    {{ elapsed(at) }}
                  </button>
                  <span v-if="g.more" class="muted">+{{ g.more }}</span>
                </span>
                <span v-else class="muted">—</span>
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
      <p v-if="view.missing" class="note">{{ view.missing }}</p>
    </template>
  </ContentCard>
</template>

<style scoped>
.over {
  color: var(--hold);
  font-weight: 700;
}
.times {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px 10px;
}
</style>
