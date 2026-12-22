<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { GCD_LOCK_MS, MIN_GCD_INTERVALS } from "../gcd";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { cursorInfo } from "../timeline";
import EstimateMark from "../ui/EstimateMark.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import StatValue from "../ui/StatValue.vue";
import CooldownPanel from "./CooldownPanel.vue";
import GaugeTable from "./GaugeTable.vue";
import JobDetails from "./JobDetails.vue";

// The rotation tab: GCD idle, weaving and GCD length as three tiles, each with a small chart; the longest gaps and
// the weaves that delayed a GCD; cooldowns and defensives; then the gauges and the job's own tables.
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
const span = computed(() => window.value.durationMs ?? 0);
const at = (ms: number) =>
  `${span.value ? (Math.min(span.value, Math.max(0, ms)) / span.value) * 100 : 0}%`;
const wide = (from: number, to: number) =>
  `${span.value ? Math.max(0.3, ((to - from) / span.value) * 100) : 0}%`;
// Every GCD-to-GCD interval of the player between 1.5 s and 3.5 s, in 0.1 s bins: what the estimate is read from.
const HIST_FROM = 1500;
const HIST_BIN = 100;
const HIST_BINS = 20;
const histogram = computed(() => {
  const times = props.analysis.row.skills
    .filter((k) => k.kind === "gcd" && !k.pet)
    .flatMap((k) => k.times)
    .sort((a, b) => a - b);
  const bins = Array.from({ length: HIST_BINS }, () => 0);
  for (let i = 1; i < times.length; i++) {
    const bin = Math.floor(
      ((times[i] as number) - (times[i - 1] as number) - HIST_FROM) / HIST_BIN,
    );
    if (bin >= 0 && bin < HIST_BINS) bins[bin] = (bins[bin] ?? 0) + 1;
  }
  const max = Math.max(1, ...bins);
  const estimate = props.analysis.idle?.estimateMs;
  const mark =
    estimate === undefined ? -1 : Math.floor((estimate - HIST_FROM) / HIST_BIN);
  return bins.map((n, i) => ({
    height: `${(n / max) * 100}%`,
    on: i === mark,
  }));
});
const jump = (fromMs: number, toMs: number) =>
  review(player.value, { fromMs: fromMs - 5000, toMs: toMs + 5000 });
</script>

<template>
  <div class="rotation">
    <p class="tip">
      <InfoTip :label="t('person.rotationTip')">
        {{ t("idle.basis") }} {{ t("weave.basis") }}
        <template v-if="idle">{{ idle.basis }}</template>
      </InfoTip>
      {{ t("person.rotationTip") }}
    </p>
    <p v-if="!idle" class="note">{{ t("idle.none") }}</p>
    <template v-else>
      <div class="tiles">
        <div class="tile">
          <StatValue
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
          <div class="strip" aria-hidden="true">
            <i
              v-for="g in analysis.idle?.gaps ?? []"
              :key="g.offsetMs"
              class="gap"
              :style="{
                left: at(g.offsetMs),
                width: wide(g.offsetMs, g.offsetMs + g.idleMs),
              }"
            ></i>
          </div>
        </div>
        <div class="tile">
          <StatValue
            :label="t('weave.title')"
            :value="
              weaves.count
                ? t('person.weaveCount', { n: weaves.count }, weaves.count)
                : t('person.weaveOk')
            "
            :tone="weaves.count ? 'hold' : 'good'"
            :sub="
              weaves.count
                ? t('person.weaveDelay', { s: seconds(weaves.delayMs) })
                : t('person.weaveFine')
            "
          />
          <div class="strip" aria-hidden="true">
            <i
              v-for="b in analysis.weaves.filter((w) => !w.long)"
              :key="b.fromMs"
              class="weave"
              :style="{ left: at(b.fromMs), width: wide(b.fromMs, b.toMs) }"
            ></i>
          </div>
        </div>
        <div class="tile">
          <StatValue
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
          >
            <template v-if="analysis.idle?.estimateMs !== undefined" #value>
              <EstimateMark>{{
                t("seconds", {
                  s: (analysis.idle.estimateMs / 1000).toFixed(2),
                })
              }}</EstimateMark>
            </template>
          </StatValue>
          <div
            class="histogram"
            role="img"
            :aria-label="t('person.gcdHistogram')"
          >
            <i
              v-for="(b, i) in histogram"
              :key="i"
              :class="{ on: b.on }"
              :style="{ height: b.height }"
            ></i>
          </div>
        </div>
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
    <CooldownPanel :analysis="analysis" />
    <GaugeTable :analysis="analysis" />
    <JobDetails :analysis="analysis" />
  </div>
</template>

<style scoped>
.rotation {
  display: grid;
  gap: 16px;
}
.tip {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-label);
}
.tiles {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 180px), 1fr));
  gap: 8px;
}
/* Three tiles of one height, each chart on the tile's floor so their baselines line up. */
.tile {
  display: grid;
  grid-template-rows: 1fr auto;
  align-items: start;
  gap: 8px;
  padding: 10px 12px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
/* The whole pull, left to right; each mark sits at its time. */
.strip {
  position: relative;
  height: 16px;
  border-radius: 3px;
  background: var(--raise);
}
.strip i {
  position: absolute;
  top: 0;
  bottom: 0;
  min-width: 2px;
}
.gap {
  background: var(--hold);
}
.weave {
  background: var(--warn);
}
.histogram {
  display: flex;
  align-items: flex-end;
  gap: 1px;
  height: 32px;
}
.histogram i {
  flex: 1;
  min-height: 1px;
  background: color-mix(in srgb, var(--accent) 40%, var(--panel));
}
.histogram i.on {
  background: var(--accent);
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
