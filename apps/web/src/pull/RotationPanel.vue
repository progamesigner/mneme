<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { GCD_LOCK_MS, MIN_GCD_INTERVALS } from "../gcd";
import type { PersonalAnalysis } from "../personal";
import { cursorInfo } from "../timeline";
import ContentCard from "../ui/ContentCard.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import StatValue from "../ui/StatValue.vue";
import { usePull } from "./context";

// GCD idle and weaving for one member: three tiles, then the longest gaps and the weaves that delayed a GCD.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName, list } = useFormat();
const { window, review } = usePull();
const MAX_ROWS = 5;
const player = computed(() => props.analysis.row.player);
const idle = computed(() => {
  const i = props.analysis.idle;
  if (!i) return undefined;
  const length = i.estimateMs ?? GCD_LOCK_MS;
  const missed = Math.floor(i.idleMs / length);
  return {
    idleMs: i.idleMs,
    share: ((i.idleMs / (i.spanMs || 1)) * 100).toFixed(1),
    missed,
    gaps: [...i.gaps].sort((a, b) => b.idleMs - a.idleMs).slice(0, MAX_ROWS),
    // How the numbers were reached, for the tip.
    basis: [
      i.estimateMs === undefined
        ? t("idle.noEstimate", { min: MIN_GCD_INTERVALS })
        : t("idle.estimate", { s: (i.estimateMs / 1000).toFixed(2) }),
      i.skipped > 0 ? t("idle.skipped", { n: i.skipped }, i.skipped) : "",
      i.downtimeMs > 0
        ? t("idle.downtime", { time: seconds(i.downtimeMs) })
        : "",
    ].join(""),
  };
});
const weaves = computed(() => {
  const all = props.analysis.weaves;
  const bad = all.filter((b) => !b.long);
  return {
    bad: [...bad].sort((a, b) => b.delayMs - a.delayMs).slice(0, MAX_ROWS),
    count: bad.length,
    delayMs: bad.reduce((sum, b) => sum + b.delayMs, 0),
    long: all.length - bad.length,
  };
});
// What the enemy was casting in the middle of a gap: often the reason for it.
const during = (fromMs: number, idleMs: number) =>
  list(
    cursorInfo(window.value, "team", fromMs + idleMs / 2).casting.map((c) =>
      skillName(c.actionId, c.action),
    ),
  );
const jump = (fromMs: number, toMs: number) =>
  review(player.value, { fromMs: fromMs - 5000, toMs: toMs + 5000 });
</script>

<template>
  <ContentCard :title="t('person.rotation')" heading-id="rotation-title">
    <template #tip>
      <InfoTip :label="t('person.rotationTip')">
        {{ t("idle.basis") }} {{ t("weave.basis") }}
        <template v-if="idle">{{ idle.basis }}</template>
      </InfoTip>
    </template>
    <p v-if="!idle" class="note">{{ t("idle.none") }}</p>
    <template v-else>
      <div class="tiles">
        <StatValue
          tile
          :label="t('idle.title')"
          :value="seconds(idle.idleMs)"
          :sub="
            t(
              'person.idleShare',
              { share: idle.share, n: idle.missed },
              idle.missed,
            )
          "
        />
        <StatValue
          tile
          :label="t('weave.title')"
          :value="
            weaves.count
              ? t('person.weaveCount', { n: weaves.count }, weaves.count)
              : t('person.weaveOk')
          "
          :tone="weaves.count ? 'warn' : 'good'"
          :sub="
            weaves.count
              ? t('person.weaveDelay', { s: seconds(weaves.delayMs) })
              : t('person.weaveFine')
          "
        />
        <StatValue
          tile
          :label="t('person.gcdLength')"
          :value="
            analysis.idle?.estimateMs === undefined
              ? '—'
              : t('seconds', {
                  s: (analysis.idle.estimateMs / 1000).toFixed(2),
                })
          "
          :sub="
            analysis.idle?.estimateMs === undefined
              ? t('person.gcdBase')
              : t('person.gcdEstimated')
          "
        />
      </div>
      <div class="pair">
        <ScrollRegion
          cards
          v-if="idle.gaps.length"
          :label="t('person.longestGaps')"
        >
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("person.longestGaps") }}</th>
                <th scope="col" class="num">{{ t("person.length") }}</th>
                <th scope="col">{{ t("person.during") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="g in idle.gaps" :key="g.offsetMs">
                <th scope="row" :data-label="t('person.longestGaps')">
                  <button
                    type="button"
                    class="time"
                    :aria-label="t('events.jump', { at: elapsed(g.offsetMs) })"
                    @click="jump(g.offsetMs, g.offsetMs + g.idleMs)"
                  >
                    {{ elapsed(g.offsetMs) }}
                  </button>
                </th>
                <td :data-label="t('person.length')" class="num">
                  {{ seconds(g.idleMs) }}
                </td>
                <td :data-label="t('person.during')" class="muted wrap">
                  {{
                    during(g.offsetMs, g.idleMs) ||
                    (g.long ? t("person.maybeMechanic") : "—")
                  }}
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
        <ScrollRegion cards v-if="weaves.bad.length" :label="t('weave.title')">
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("person.weaveAt") }}</th>
                <th scope="col" class="num">{{ t("person.weaves") }}</th>
                <th scope="col" class="num">{{ t("person.delay") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="b in weaves.bad" :key="b.fromMs">
                <th scope="row" :data-label="t('person.weaveAt')">
                  <button
                    type="button"
                    class="time"
                    :aria-label="t('events.jump', { at: elapsed(b.fromMs) })"
                    @click="jump(b.fromMs, b.fromMs + b.delayMs)"
                  >
                    {{ elapsed(b.fromMs) }}
                  </button>
                </th>
                <td :data-label="t('person.weaves')" class="num">
                  {{ b.weaves }} / {{ b.allowed }}
                </td>
                <td :data-label="t('person.delay')" class="num">
                  {{ seconds(b.delayMs) }}
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </div>
      <p v-if="weaves.long" class="note">
        {{ t("weave.long", { n: weaves.long }, weaves.long) }}
      </p>
    </template>
  </ContentCard>
</template>

<style scoped>
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 130px), 1fr));
  gap: 8px;
}
/* The two tables sit side by side when the card is wide enough. */
.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr));
  align-items: start;
  gap: 12px 24px;
}
.wrap {
  white-space: normal;
}
</style>
