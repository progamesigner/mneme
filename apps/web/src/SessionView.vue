<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { FileWindow } from "./report";
import { useStale } from "./stale";
import { windowPhases } from "./timeline";
import { type FightTrend, onlyFile } from "./trends";
import ContentCard from "./ui/ContentCard.vue";
import InfoTip from "./ui/InfoTip.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";
import StaleMark from "./ui/StaleMark.vue";
import StatValue from "./ui/StatValue.vue";

// Everything read so far (or one file's part): totals, one card per fight with its pulls, then single fights.
const props = defineProps<{
  fights: readonly FightTrend<FileWindow>[];
  files: readonly string[];
  idle: number;
  labelIn: (
    fight: FightTrend<FileWindow> | undefined,
  ) => (player: number) => string;
}>();
const file = defineModel<number | undefined>("file");
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { number, startDay, startClock, duration, elapsed, remaining } =
  useFormat();
const staleOf = useStale();

type Fight = FightTrend<FileWindow>;
type Pull = Fight["pulls"][number];
const shown = computed(() => onlyFile(props.fights, file.value));
// A fight gets a card when it was pulled more than once or ended with a clear or wipe.
const cards = computed(() =>
  shown.value.filter(
    (f) =>
      f.pulls.length > 1 || f.pulls.some((p) => p.window.outcome !== "unknown"),
  ),
);
const others = computed(() =>
  shown.value.filter((f) => !cards.value.includes(f)),
);
const pulls = computed(() => shown.value.flatMap((f) => f.pulls));
const totals = computed(() => {
  const starts = pulls.value.map((p) => p.window.startMs);
  const from = startDay(Math.min(...starts));
  const to = startDay(Math.max(...starts));
  return {
    title: from === to ? from : t("session.range", { from, to }),
    fights: shown.value.length,
    pulls: pulls.value.length,
    clears: pulls.value.filter((p) => p.window.outcome === "clear").length,
    time: duration(
      pulls.value.reduce((sum, p) => sum + (p.window.durationMs ?? 0), 0),
    ),
  };
});
const fightName = (f: Fight) =>
  [f.zone?.name || t("groups.unknownZone"), f.target]
    .filter(Boolean)
    .join(t("nameColon"));
const fightSub = (f: Fight) =>
  [
    startDay(f.pulls[0]?.window.startMs ?? 0),
    f.firstClear
      ? t("session.cleared", { n: f.firstClear })
      : f.bestWipe !== undefined
        ? t("session.bestWipe", { hp: remaining(f.bestWipe) })
        : "",
  ]
    .filter(Boolean)
    .join("・");
// Wipes by the phase they ended in (phases split at untargetable stretches), then clears.
const where = (f: Fight) => {
  const counts: number[] = [];
  for (const p of f.pulls)
    if (p.window.outcome === "wipe") {
      const phase = windowPhases(p.window).length || 1;
      counts[phase - 1] = (counts[phase - 1] ?? 0) + 1;
    }
  const parts = [...counts.entries()].map(([i, n = 0]) => ({
    key: `p${i + 1}`,
    text: t("session.phase", { n: i + 1 }),
    n,
    tone: i === 0 ? "muted" : "warn",
  }));
  const clears = f.pulls.filter((p) => p.window.outcome === "clear").length;
  if (clears)
    parts.push({
      key: "clear",
      text: t("groups.clear"),
      n: clears,
      tone: "good",
    });
  return parts.filter((p) => p.n > 0);
};
const whereLabel = (f: Fight) =>
  where(f)
    .map((p) => `${p.text} ${p.n}`)
    .join(t("listSep"));
const depth = (p: Pull) => (p.window.outcome === "clear" ? 1 : 1 - p.remaining);
const result = (p: Pull) =>
  p.window.outcome === "clear"
    ? t("groups.clear")
    : t(p.window.outcome === "wipe" ? "groups.wipeAt" : "trend.left", {
        hp: remaining(p.remaining),
      });
const firstIssue = (f: Fight, p: Pull) => {
  const d = p.window.deaths[0];
  if (d)
    return t("session.firstDeath", {
      at: elapsed(d.offsetMs),
      player: props.labelIn(f)(d.player),
    });
  const bare = p.window.raidwides.find((r) => r.unmitigated);
  return bare ? t("session.firstBare", { at: elapsed(bare.offsetMs) }) : "—";
};
// Long fights show their latest pulls; the rest open on request.
const RECENT = 5;
const expanded = ref(new Set<Fight>());
const rows = (f: Fight) => {
  const latest = [...f.pulls].reverse();
  return expanded.value.has(f) ? latest : latest.slice(0, RECENT);
};
const expand = (f: Fight) => {
  expanded.value = new Set([...expanded.value, f]);
};
</script>

<template>
  <section class="session" aria-labelledby="session-title">
    <header class="head">
      <div class="title">
        <h1 id="session-title">{{ totals.title }}</h1>
        <p v-if="file !== undefined" class="filter">
          <span class="tag accent">{{
            t("session.fileOnly", { file: files[file] })
          }}</span>
          <button type="button" class="link" @click="file = undefined">
            {{ t("session.allFiles") }}
          </button>
        </p>
      </div>
      <div class="stats">
        <StatValue
          :label="t('session.fights')"
          :value="String(totals.fights)"
        />
        <StatValue :label="t('session.pulls')" :value="String(totals.pulls)" />
        <StatValue
          :label="t('session.clears')"
          :value="String(totals.clears)"
          :tone="totals.clears ? 'good' : undefined"
        />
        <StatValue :label="t('session.time')" :value="totals.time" />
      </div>
    </header>

    <ContentCard
      v-for="f in cards"
      :key="f.pulls[0]?.window.key ?? ''"
      tag="article"
      :aria-label="fightName(f)"
    >
      <div class="fight-head">
        <div>
          <h2>{{ fightName(f) }}</h2>
          <p class="sub">{{ fightSub(f) }}</p>
        </div>
        <div v-if="where(f).length" class="where">
          <p class="where-head">
            <span>{{ t("session.where") }}</span>
            <span>{{
              t("session.pullCount", { n: f.pulls.length }, f.pulls.length)
            }}</span>
          </p>
          <div class="stack" role="img" :aria-label="whereLabel(f)">
            <span
              v-for="part in where(f)"
              :key="part.key"
              :class="part.tone"
              :style="{ flexGrow: part.n }"
            ></span>
          </div>
          <p class="legend" aria-hidden="true">
            <span v-for="part in where(f)" :key="part.key"
              ><i :class="part.tone"></i>{{ part.text }} {{ part.n }}</span
            >
          </p>
        </div>
      </div>
      <div v-if="f.pulls.length > 1" class="chart">
        <p class="chart-label">
          {{ t("session.progress") }}
          <InfoTip :label="t('session.progressTip')">
            {{ t("session.progressText") }}
          </InfoTip>
        </p>
        <div class="bars">
          <button
            v-for="p in f.pulls"
            :key="p.window.key"
            type="button"
            :class="[
              p.window.outcome,
              { stale: staleOf(p.window.file) !== undefined },
            ]"
            :aria-label="
              [
                t('session.openPull', { n: p.number, result: result(p) }),
                staleOf(p.window.file) === undefined
                  ? ''
                  : t('stale.mark', { v: staleOf(p.window.file) }),
              ]
                .filter(Boolean)
                .join(' ')
            "
            @click="emit('select', p.window.key)"
          >
            <small aria-hidden="true">{{
              p.window.outcome === "clear" ? "✓" : remaining(p.remaining)
            }}</small>
            <span
              class="bar"
              :style="{ '--d': Math.max(0.03, depth(p)) }"
            ></span>
            <small aria-hidden="true">{{ p.number }}</small>
          </button>
        </div>
      </div>
      <ScrollRegion :label="fightName(f)">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("trend.pull") }}</th>
              <th scope="col">{{ t("trend.result") }}</th>
              <th scope="col">{{ t("trend.start") }}</th>
              <th scope="col">{{ t("trend.duration") }}</th>
              <th scope="col" class="num">{{ t("trend.dps") }}</th>
              <th scope="col" class="num">{{ t("trend.deaths") }}</th>
              <th scope="col">{{ t("session.firstIssue") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in rows(f)" :key="p.window.key" class="clickable">
              <th scope="row">
                <button
                  type="button"
                  class="row-link"
                  @click="emit('select', p.window.key)"
                >
                  {{ t("session.pull", { n: p.number }) }}
                </button>
                <StaleMark :file="p.window.file" />
              </th>
              <td>
                <span
                  class="tag"
                  :class="
                    p.window.outcome === 'clear'
                      ? 'good'
                      : p.window.outcome === 'wipe'
                        ? 'bad'
                        : ''
                  "
                  >{{
                    result(p)
                  }}</span
                >
              </td>
              <td class="muted">{{ startClock(p.window.startMs) }}</td>
              <td>{{ duration(p.window.durationMs) }}</td>
              <td class="num">{{ number(p.window.dps) }}</td>
              <td class="num" :class="{ dead: p.window.deaths.length }">
                {{ p.window.deaths.length || "—" }}
              </td>
              <td class="muted">{{ firstIssue(f, p) }}</td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
      <p v-if="f.pulls.length > RECENT && !expanded.has(f)" class="more">
        <button type="button" class="link" @click="expand(f)">
          {{ t("session.showAll", { n: f.pulls.length }) }}
        </button>
      </p>
    </ContentCard>

    <ul v-if="others.length" class="others" :aria-label="t('session.others')">
      <li v-for="f in others" :key="f.pulls[0]?.window.key">
        <button
          type="button"
          class="other"
          @click="emit('select', f.pulls[0]?.window.key ?? '')"
        >
          <span class="other-head">
            <strong>{{ fightName(f) }}</strong>
            <small>{{ startClock(f.pulls[0]?.window.startMs ?? 0) }}</small>
          </span>
          <span class="muted">
            {{ duration(f.pulls[0]?.window.durationMs) }} ·
            {{ number(f.pulls[0]?.window.dps ?? 0) }} DPS
          </span>
        </button>
      </li>
    </ul>
    <p v-if="idle > 0 && file === undefined" class="note">
      {{ t("session.idle", { n: idle }, idle) }}
    </p>
  </section>
</template>

<style scoped>
.session {
  display: grid;
  gap: 20px;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 12px 32px;
}
.title {
  display: grid;
  gap: 8px;
  margin-inline-end: auto;
}
h1 {
  font-size: 28px;
  font-weight: 700;
}
.filter {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin: 0;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 12px 28px;
}
.fight-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px 24px;
}
h2 {
  font-size: 18px;
  font-weight: 700;
}
.where {
  display: grid;
  gap: 6px;
  width: min(100%, 320px);
}
.where p,
.more {
  margin: 0;
}
.where-head {
  display: flex;
  justify-content: space-between;
  color: var(--muted);
  font-size: 12px;
}
.stack {
  display: flex;
  gap: 2px;
  height: 12px;
  overflow: hidden;
  border-radius: 6px;
}
.stack span {
  flex: 1 1 0;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  font-size: 12px;
}
.legend i {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-inline-end: 4px;
  border-radius: 2px;
}
.stack .muted,
.legend .muted {
  background: var(--muted);
  opacity: 0.55;
}
.stack .warn,
.legend .warn {
  background: var(--warn);
}
.stack .good,
.legend .good {
  background: var(--good);
}
.chart {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 12px;
}
.chart-label {
  display: flex;
  align-items: center;
  align-self: start;
  gap: 2px;
  margin: 0;
  color: var(--muted);
  font-size: 12px;
}
.bars {
  display: flex;
  gap: 6px;
  height: 132px;
  overflow-x: auto;
  border-bottom: 1px solid var(--line);
}
.bars button {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  flex: 1 0 28px;
  max-width: 56px;
  gap: 2px;
  text-align: center;
}
.bar {
  height: calc((100% - 34px) * var(--d));
  border-radius: 3px 3px 0 0;
  background: var(--accent);
  opacity: 0.7;
}
.bars small {
  color: var(--muted);
  font-size: 12px;
}
.bars button.unknown .bar {
  background: var(--muted);
  opacity: 0.55;
}
.bars button.clear .bar {
  background: var(--good);
  opacity: 1;
}
.bars button:hover .bar {
  opacity: 1;
}
/* A pull from an older analysis version: striped, and named in the button's label. */
.bars button.stale .bar {
  background: repeating-linear-gradient(
    135deg,
    var(--warn) 0 4px,
    transparent 4px 8px
  );
  outline: 1px solid var(--warn);
  opacity: 1;
}
.row-link {
  font-weight: 600;
}
/* The whole row opens the pull; the button keeps it reachable by keyboard. */
tr.clickable {
  position: relative;
}
.row-link::after {
  content: "";
  position: absolute;
  inset: 0;
}
.dead {
  color: var(--bad);
  font-weight: 600;
}
.others {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.other {
  display: grid;
  gap: 4px;
  box-sizing: border-box;
  width: 100%;
  height: 100%;
  padding: 14px 16px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  font-size: 13px;
}
.other:hover {
  border-color: var(--accent);
}
.other-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.other-head strong {
  font-size: 14px;
}
.other-head small {
  color: var(--muted);
}
@media (width < 560px) {
  .chart {
    grid-template-columns: 1fr;
  }
}
</style>
