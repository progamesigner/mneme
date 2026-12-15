<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import InfoTip from "./InfoTip.vue";
import type { FileWindow } from "./report";
import { windowPhases } from "./timeline";
import type { FightTrend } from "./trends";

// Everything read so far: totals, then one card per fight with its pulls; single unmarked fights are listed last.
const props = defineProps<{
  fights: readonly FightTrend<FileWindow>[];
  idle: number;
  label: (player: number) => string;
}>();
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { number, day, clock, duration, elapsed, remaining } = useFormat();

type Fight = FightTrend<FileWindow>;
type Pull = Fight["pulls"][number];
// A fight gets a card when it was pulled more than once or ended with a clear or wipe.
const cards = computed(() =>
  props.fights.filter(
    (f) =>
      f.pulls.length > 1 || f.pulls.some((p) => p.window.outcome !== "unknown"),
  ),
);
const others = computed(() =>
  props.fights.filter((f) => !cards.value.includes(f)),
);
const pulls = computed(() => props.fights.flatMap((f) => f.pulls));
const totals = computed(() => {
  const starts = pulls.value.map((p) => p.window.startMs);
  const from = day(Math.min(...starts));
  const to = day(Math.max(...starts));
  return {
    title: from === to ? from : t("session.range", { from, to }),
    fights: props.fights.length,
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
    clear: false,
  }));
  const clears = f.pulls.filter((p) => p.window.outcome === "clear").length;
  if (clears)
    parts.push({
      key: "clear",
      text: t("groups.clear"),
      n: clears,
      clear: true,
    });
  const total = parts.reduce((sum, p) => sum + p.n, 0);
  return parts
    .filter((p) => p.n > 0)
    .map((p) => ({ ...p, share: p.n / (total || 1) }));
};
const depth = (p: Pull) => (p.window.outcome === "clear" ? 1 : 1 - p.remaining);
const result = (p: Pull) =>
  p.window.outcome === "clear"
    ? t("groups.clear")
    : t(p.window.outcome === "wipe" ? "groups.wipeAt" : "trend.left", {
        hp: remaining(p.remaining),
      });
const firstIssue = (p: Pull) => {
  const d = p.window.deaths[0];
  return d
    ? t("session.firstDeath", {
        at: elapsed(d.offsetMs),
        player: props.label(d.player),
      })
    : "—";
};
</script>

<template>
  <section class="session" aria-labelledby="session-title">
    <header class="head">
      <h1 id="session-title">{{ totals.title }}</h1>
      <dl class="stats">
        <div>
          <dt>{{ t("session.fights") }}</dt>
          <dd>{{ totals.fights }}</dd>
        </div>
        <div>
          <dt>{{ t("session.pulls") }}</dt>
          <dd>{{ totals.pulls }}</dd>
        </div>
        <div>
          <dt>{{ t("session.clears") }}</dt>
          <dd>{{ totals.clears }}</dd>
        </div>
        <div>
          <dt>{{ t("session.time") }}</dt>
          <dd>{{ totals.time }}</dd>
        </div>
      </dl>
    </header>

    <article
      v-for="f in cards"
      :key="f.pulls[0]?.window.key"
      class="card"
      :aria-labelledby="`fight-${f.pulls[0]?.window.key}`"
    >
      <header class="card-head">
        <h2 :id="`fight-${f.pulls[0]?.window.key}`">{{ fightName(f) }}</h2>
        <span class="chip">{{
          t("session.pullCount", { n: f.pulls.length }, f.pulls.length)
        }}</span>
        <span v-if="f.firstClear" class="chip good">
          {{ t("session.cleared", { n: f.firstClear }) }}
        </span>
        <span v-if="f.bestWipe !== undefined" class="chip">
          {{ t("groups.best", { hp: remaining(f.bestWipe) }) }}
        </span>
      </header>
      <div class="charts">
        <div v-if="where(f).length" class="chart">
          <h3>
            {{ t("session.where") }}
            <InfoTip :label="t('session.whereTip')">
              {{ t("session.whereText") }}
            </InfoTip>
          </h3>
          <ul class="stack">
            <li
              v-for="part in where(f)"
              :key="part.key"
              :class="{ clear: part.clear }"
              :style="{ flexGrow: part.share }"
            >
              {{ part.text }} {{ part.n }}
            </li>
          </ul>
        </div>
        <div class="chart">
          <h3>
            {{ t("session.progress") }}
            <InfoTip :label="t('session.progressTip')">
              {{ t("session.progressText") }}
            </InfoTip>
          </h3>
          <div class="bars">
            <button
              v-for="p in f.pulls"
              :key="p.window.key"
              type="button"
              :class="p.window.outcome"
              :aria-label="
                t('session.openPull', { n: p.number, result: result(p) })
              "
              @click="emit('select', p.window.key)"
            >
              <span
                :style="{ height: `${Math.max(4, depth(p) * 100)}%` }"
              ></span>
              <small aria-hidden="true">{{ p.number }}</small>
            </button>
          </div>
        </div>
      </div>
      <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: lets keyboard users scroll a wide table (Safari does not focus scrollers) -->
      <section class="scroll" tabindex="0" :aria-label="fightName(f)">
        <table>
          <thead>
            <tr>
              <th scope="col">{{ t("trend.pull") }}</th>
              <th scope="col">{{ t("trend.start") }}</th>
              <th scope="col">{{ t("trend.duration") }}</th>
              <th scope="col">{{ t("trend.result") }}</th>
              <th scope="col" class="num">{{ t("trend.dps") }}</th>
              <th scope="col" class="num">{{ t("trend.deaths") }}</th>
              <th scope="col">{{ t("session.firstIssue") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="p in f.pulls" :key="p.window.key">
              <th scope="row">
                <button
                  type="button"
                  class="link"
                  @click="emit('select', p.window.key)"
                >
                  {{ t("session.pull", { n: p.number }) }}
                </button>
              </th>
              <td>{{ clock(p.window.startMs) }}</td>
              <td>{{ duration(p.window.durationMs) }}</td>
              <td :class="p.window.outcome">{{ result(p) }}</td>
              <td class="num">{{ number(p.window.dps) }}</td>
              <td class="num">{{ p.window.deaths.length || "—" }}</td>
              <td>{{ firstIssue(p) }}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </article>

    <article v-if="others.length" class="card" aria-labelledby="others-title">
      <h2 id="others-title">{{ t("session.others") }}</h2>
      <ul class="others">
        <li v-for="f in others" :key="f.pulls[0]?.window.key">
          <button
            type="button"
            class="link"
            @click="emit('select', f.pulls[0]?.window.key ?? '')"
          >
            {{ fightName(f) }}
          </button>
          <span class="meta">
            {{ clock(f.pulls[0]?.window.startMs ?? 0) }} ·
            {{ duration(f.pulls[0]?.window.durationMs) }} ·
            {{ number(f.pulls[0]?.window.dps ?? 0) }} DPS
          </span>
        </li>
      </ul>
    </article>
    <p v-if="idle > 0" class="note">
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
  justify-content: space-between;
  gap: 12px 32px;
}
h1 {
  margin: 0;
  font: 700 clamp(24px, 4vw, 32px) / 1.2 var(--display);
}
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 28px;
  margin: 0;
}
.stats dt {
  color: var(--muted);
  font-size: 12px;
}
.stats dd {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
}
.card {
  display: grid;
  gap: 16px;
  padding: clamp(14px, 3vw, 24px);
  background: var(--panel);
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
}
.card-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
h2 {
  margin: 0 8px 0 0;
  font: 600 18px var(--display);
}
h2::before {
  content: "◆";
  margin-inline-end: 8px;
  color: var(--gold);
  font-size: 0.7em;
  vertical-align: 0.15em;
}
h3 {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0 0 8px;
  color: var(--muted);
  font-size: 13px;
  font-weight: 500;
}
.chip {
  padding: 2px 10px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--raise);
  color: var(--muted);
  font-size: 12px;
}
.chip.good {
  border-color: var(--good);
  color: var(--good);
}
.charts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
  gap: 16px 32px;
}
.stack {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  gap: 2px;
  height: 28px;
  overflow: hidden;
  border-radius: 6px;
}
.stack li {
  flex: 1 1 0;
  min-width: 3em;
  display: grid;
  place-items: center;
  background: var(--badsoft);
  color: var(--bad);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.stack li.clear {
  background: var(--soft);
  color: var(--good);
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  height: 72px;
  overflow-x: auto;
}
.bars button {
  display: grid;
  grid-template-rows: 1fr auto;
  align-items: end;
  flex: 0 0 auto;
  width: 24px;
  height: 100%;
  padding: 0;
  border: 0;
  background: none;
  cursor: pointer;
}
.bars button span {
  display: block;
  border-radius: 3px 3px 0 0;
  background: var(--bad);
}
.bars button.clear span {
  background: var(--good);
}
.bars button.unknown span {
  background: var(--muted);
}
.bars button:hover span {
  opacity: 0.8;
}
.bars small {
  color: var(--muted);
  font-size: 11px;
  text-align: center;
}
.scroll {
  overflow-x: auto;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
  white-space: nowrap;
}
th,
td {
  padding: 8px 12px;
  border-top: 1px solid var(--hair);
  text-align: start;
  font-weight: 400;
}
thead th {
  border-top: 0;
  background: var(--raise);
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.num {
  text-align: end;
}
td.clear {
  color: var(--good);
}
td.wipe {
  color: var(--bad);
}
.link {
  padding: 0;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 3px;
}
.others {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
.others li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
}
.note,
.meta {
  color: var(--muted);
}
.note {
  margin: 0;
  font-size: 14px;
}
</style>
