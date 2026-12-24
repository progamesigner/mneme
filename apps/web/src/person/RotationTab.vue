<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { GCD_LOCK_MS } from "../gcd";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { cursorInfo } from "../timeline";
import DataTable from "../ui/DataTable.vue";
import EstimateMark from "../ui/EstimateMark.vue";
import StatValue from "../ui/StatValue.vue";
import CooldownPanel from "./CooldownPanel.vue";
import GaugeTable from "./GaugeTable.vue";
import JobDetails from "./JobDetails.vue";

// The rotation tab: GCD idle, weaving and GCD length as three tiles, each with a small chart; the longest gaps and
// the weaves that delayed a GCD; cooldowns and defensives; then the gauges and the job's own tables.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { seconds, skillName, list } = useFormat();
const { window, review } = usePull();
const MAX_ROWS = 5;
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
const jump = (at: number, toMs: number) => ({
  times: [
    {
      at,
      go: () =>
        review(props.analysis.row.player, {
          fromMs: at - 5000,
          toMs: toMs + 5000,
        }),
    },
  ],
});
const gapRows = computed(() =>
  (idle.value?.gaps ?? []).map((g) => ({
    key: g.offsetMs,
    cells: {
      at: jump(g.offsetMs, g.offsetMs + g.idleMs),
      length: seconds(g.idleMs),
      during: {
        text:
          during(g.offsetMs, g.idleMs) ||
          (g.long ? t("person.maybeMechanic") : "—"),
        tone: "muted wrap",
      },
    },
  })),
);
const weaveRows = computed(() =>
  weaves.value.bad.map((b) => ({
    key: b.fromMs,
    cells: {
      at: jump(b.fromMs, b.fromMs + b.delayMs),
      weaves: `${b.weaves} / ${b.allowed}`,
      delay: seconds(b.delayMs),
    },
  })),
);
</script>

<template>
  <div class="rotation">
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
        <DataTable
          v-if="gapRows.length"
          label-first
          :label="t('person.longestGaps')"
          :columns="[
            { key: 'at', label: t('person.longestGaps') },
            { key: 'length', label: t('person.length'), num: true },
            { key: 'during', label: t('person.during') },
          ]"
          :rows="gapRows"
        />
        <DataTable
          v-if="weaveRows.length"
          label-first
          :label="t('weave.title')"
          :columns="[
            { key: 'at', label: t('person.weaveAt') },
            { key: 'weaves', label: t('person.weaves'), num: true },
            { key: 'delay', label: t('person.delay'), num: true },
          ]"
          :rows="weaveRows"
        />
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
.pair :deep(.wrap) {
  white-space: normal;
}
</style>
