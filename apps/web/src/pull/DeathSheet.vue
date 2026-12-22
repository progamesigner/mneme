<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { wipeAttackAt } from "../raidwides";
import type { RecapReport } from "../report";
import { mitigationNames } from "../statuses";
import { hpSteps, killingBlow, statusesAt } from "../timeline";
import AmountText from "../ui/AmountText.vue";
import InfoTip from "../ui/InfoTip.vue";
import JobIcon from "../ui/JobIcon.vue";
import { lastShown } from "../ui/last-shown";
import ScrollRegion from "../ui/ScrollRegion.vue";
import ShareMeter from "../ui/ShareMeter.vue";
import SideSheet from "../ui/SideSheet.vue";
import { usePull, usePullText } from "./context";

// One death's recap: who and when, the likely killing blow, statuses then, HP over the last seconds and every line.
const props = defineProps<{ index: number | undefined }>();
const emit = defineEmits<{ show: [index: number]; close: [] }>();
const { t } = useI18n();
const { number, percent, elapsed } = useFormat();
const { window, label, review, openPerson } = usePull();
const { abbreviationOf, sourceText, recapName, hpText, reviveOf, jobOf } =
  usePullText();
const RECAP_MS = 15000;
// The sheet slides out after it closes, so it keeps the last death on screen meanwhile.
const shown = lastShown(() => props.index);
const death = computed(() =>
  shown.value === undefined ? undefined : window.value.deaths[shown.value],
);
const blow = computed(() =>
  death.value ? killingBlow(death.value) : undefined,
);
const steps = computed(() =>
  death.value ? hpSteps(death.value.recap, RECAP_MS) : [],
);
// A dot per line with logged HP: red for damage, green for healing.
const dots = computed(() =>
  (death.value?.recap ?? [])
    .filter((e) => e.hp !== undefined && e.maxHp)
    .map((e, i) => ({
      key: i,
      x: Math.max(0, (e.offsetMs + RECAP_MS) / RECAP_MS) * 1000,
      y: 100 - Math.min(1, (e.hp ?? 0) / (e.maxHp || 1)) * 100,
      heal: e.heal > 0 && e.damage === 0,
    })),
);
// Statuses held just before the likely killing blow (else the death), mitigation first.
const statuses = computed(() => {
  const d = death.value;
  const row = d && window.value.rows.find((r) => r.player === d.player);
  if (!d || !row) return [];
  const at = d.offsetMs + (blow.value?.offsetMs ?? 0);
  return statusesAt(row, at, mitigationNames(window.value.rows));
});
const covered = computed(() => statuses.value.some((s) => s.mitigation));
// A wipe attack kills through any mitigation, so the sheet says so instead of asking for mitigation.
const wipe = computed(() => {
  const d = death.value;
  const b = blow.value;
  return (
    d !== undefined &&
    b !== undefined &&
    wipeAttackAt(
      window.value.raidwides,
      d.player,
      d.offsetMs + b.offsetMs,
      b.actionId,
    ) !== undefined
  );
});
// The logged HP is from before the line's effects, so damage at or above it can be the killing blow.
const lethal = (e: RecapReport) =>
  e.hp !== undefined && e.damage >= e.hp && e.damage > 0;
const blowLine = computed(() => {
  const b = blow.value;
  if (!b) return "";
  return [t("deaths.blowFrom", { source: sourceText(b.source), hp: hpText(b) })]
    .filter(Boolean)
    .join("・");
});
const toTimeline = () => {
  const d = death.value;
  if (!d) return;
  emit("close");
  review(d.player, { fromMs: d.offsetMs - RECAP_MS, toMs: d.offsetMs + 2000 });
};
</script>

<template>
  <SideSheet
    :open="index !== undefined && death !== undefined"
    labelledby="death-title"
    edge="auto"
    @close="emit('close')"
  >
    <template v-if="death && shown !== undefined" #head>
      <header class="head">
        <h2 id="death-title">{{ t("deaths.recap") }}</h2>
        <InfoTip :label="t('deaths.recapTip')">{{
          t("deaths.recapNote")
        }}</InfoTip>
        <span class="grow"></span>
        <button
          type="button"
          class="btn icon"
          :aria-label="t('deaths.prev')"
          :disabled="shown === 0"
          @click="emit('show', shown - 1)"
        >
          ‹
        </button>
        <span class="count">{{
          t("deaths.position", { i: shown + 1, n: window.deaths.length })
        }}</span>
        <button
          type="button"
          class="btn icon"
          :aria-label="t('deaths.next')"
          :disabled="shown + 1 >= window.deaths.length"
          @click="emit('show', shown + 1)"
        >
          ›
        </button>
        <button
          type="button"
          class="btn icon"
          :aria-label="t('deaths.close')"
          @click="emit('close')"
        >
          ✕
        </button>
      </header>
    </template>
    <template v-if="death && shown !== undefined">
      <div class="who">
        <JobIcon :abbreviation="abbreviationOf(death.player)" :size="48" />
        <div>
          <p class="name">
            {{
              t("deaths.who", {
                player: label(death.player),
                job: jobOf(death.player),
                at: elapsed(death.offsetMs),
              })
            }}
          </p>
          <p class="sub">
            {{ reviveOf(shown) ?? t("deaths.noRevive")
            }}<template v-if="death.afterEnd"
              >・{{ t("deaths.afterEnd") }}</template
            >
          </p>
        </div>
      </div>
      <p v-if="death.recap.length === 0" class="note">
        {{ t("deaths.noRecap") }}
      </p>
      <template v-else>
        <figure v-if="steps.length" class="chart">
          <span class="full" aria-hidden="true">{{ t("deaths.fullHp") }}</span>
          <svg role="img" viewBox="0 0 1000 100" preserveAspectRatio="none">
            <title>
              {{ t("deaths.chart", { hp: percent(steps.at(-2)?.[1] ?? 0) }) }}
            </title>
            <polyline
              :points="
                steps.map(([x, y]) => `${x * 1000},${100 - y * 100}`).join(' ')
              "
            />
          </svg>
          <span
            v-for="d in dots"
            :key="d.key"
            class="dot"
            :class="{ heal: d.heal }"
            :style="{ left: `${d.x / 10}%`, top: `${d.y}%` }"
            aria-hidden="true"
          ></span>
          <figcaption>
            <span>{{ t("deaths.chartStart", { s: RECAP_MS / 1000 }) }}</span>
            <span>−10</span>
            <span>−5</span>
            <span>{{ t("deaths.chartEnd") }}</span>
          </figcaption>
        </figure>
      </template>
      <div v-if="blow" class="blow">
        <p class="blow-head">
          <strong>{{ recapName(blow) }}</strong>
          <b class="hit">−{{ number(blow.damage) }}</b>
        </p>
        <p class="blow-sub">
          <span class="visually-hidden">{{ t("deaths.lastBlow") }}</span>{{
            blowLine
          }}<span v-if="wipe" class="tag wipe">{{ t("raidwide.wipe") }}</span
          ><span v-else-if="!covered" class="tag">{{
            t("deaths.noMitigation")
          }}</span>
        </p>
      </div>
      <template v-if="death.recap.length">
        <ScrollRegion :label="t('deaths.window')">
          <table class="data recap">
            <thead>
              <tr>
                <th scope="col" class="num">{{ t("deaths.offset") }}</th>
                <th scope="col">{{ t("deaths.skill") }}</th>
                <th scope="col" class="num">{{ t("deaths.value") }}</th>
                <th scope="col">
                  <span class="long">{{ t("deaths.hp") }}</span
                  ><span class="short" aria-hidden="true">{{
                    t("deaths.hpShort")
                  }}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(e, j) in death.recap"
                :key="j"
                :class="{ bad: lethal(e) }"
              >
                <th
                  scope="row"
                  :data-label="t('deaths.offset')"
                  class="num muted"
                >
                  {{
                    t("deaths.seconds", {
                      s: `${e.offsetMs < 0 ? "−" : ""}${Math.abs(e.offsetMs / 1000).toFixed(1)}`,
                    })
                  }}
                </th>
                <td :data-label="t('deaths.skill')">
                  {{ recapName(e) }}
                  <small>{{ sourceText(e.source) }}</small>
                </td>
                <td :data-label="t('deaths.value')" class="num">
                  <AmountText
                    v-if="e.damage > 0"
                    class="damage"
                    :value="e.damage"
                    sign="−"
                  />
                  <AmountText
                    v-if="e.heal > 0"
                    class="heal"
                    :value="e.heal"
                    sign="+"
                  />
                  <span v-if="lethal(e)" class="visually-hidden">{{
                    t("deaths.lethal")
                  }}</span>
                </td>
                <td :data-label="t('deaths.hp')">
                  <ShareMeter
                    v-if="e.hp !== undefined && e.maxHp"
                    :value="e.hp / e.maxHp"
                    :tone="e.hp / e.maxHp < 0.3 ? 'bad' : 'good'"
                    width="auto"
                    >{{
                      percent(e.hp / e.maxHp)
                    }}</ShareMeter
                  >
                  <template v-else>{{ hpText(e) }}</template>
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </template>
      <div v-if="statuses.length || (!blow && !covered)" class="on-them">
        <span class="label" id="death-statuses">{{
          t("deaths.statuses")
        }}</span>
        <ul class="chips" aria-labelledby="death-statuses">
          <li
            v-for="s in statuses"
            :key="s.effectId"
            :class="{ guard: s.mitigation }"
          >
            {{ s.name || t("noName") }}
          </li>
          <li v-if="!blow && !covered" class="none">
            {{ t("deaths.noMitigation") }}
          </li>
        </ul>
      </div>
      <div class="next">
        <span class="kicker">{{ t("deaths.tryNext") }}</span>
        <p>{{ t(wipe ? "deaths.nextWipe" : "deaths.next") }}</p>
      </div>
      <p class="actions">
        <button
          type="button"
          class="btn outline"
          @click="
            emit('close');
            openPerson(death.player);
          "
        >
          {{ t("deaths.openPerson") }}
        </button>
      </p>
    </template>
    <template v-if="death && shown !== undefined" #foot>
      <button type="button" class="btn primary review" @click="toTimeline">
        <svg class="aim" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="7" />
          <path d="M12 1v5M12 18v5M1 12h5M18 12h5" />
        </svg>
        {{
          t("deaths.review", {
            from: elapsed(Math.max(0, death.offsetMs - RECAP_MS)),
            to: elapsed(death.offsetMs + 2000),
          })
        }}
      </button>
    </template>
  </SideSheet>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  gap: 8px;
}
h2 {
  font-size: 18px;
  font-weight: 700;
}
.count {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.grow {
  flex: 1;
}
p {
  margin: 0;
}
.who {
  display: flex;
  align-items: center;
  gap: 12px;
}
.name {
  font-size: 18px;
  font-weight: 700;
}
.sub {
  color: var(--muted);
  font-size: 13px;
}
/* The killing blow: its name with the damage at the far end, what was known about it underneath. */
.blow {
  display: grid;
  gap: 6px;
  padding: 14px 16px;
  border-radius: 10px;
  background: var(--badsoft);
}
.blow-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
}
.blow-head strong {
  flex: 1;
  font-size: 17px;
}
.hit {
  color: var(--bad);
  font-size: 19px;
  font-variant-numeric: tabular-nums;
}
.blow-sub {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  color: var(--muted);
  font-size: 13px;
}
.blow-sub .tag {
  padding: 0 8px;
  border: 1px solid var(--bad);
  border-radius: 999px;
  color: var(--bad);
}
.blow-sub .tag.wipe {
  border-color: var(--line);
  color: var(--text);
}
.kicker {
  color: var(--bad);
  font-size: 12px;
  font-weight: 600;
}
.on-them {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
}
.on-them .label {
  color: var(--muted);
  font-size: 13px;
}
.review {
  width: 100%;
  min-height: 48px;
  justify-content: center;
  gap: 8px;
}
.aim {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2.5;
  stroke-linecap: round;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.chips li {
  padding: 2px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--raise);
  font-size: 12px;
}
.chips .guard {
  background: color-mix(in srgb, var(--guard) 18%, transparent);
  color: var(--text);
  font-weight: 600;
}
.chips .none {
  border: 1px dashed var(--bad);
  background: none;
  color: var(--bad);
}
.chart {
  position: relative;
  margin: 0 0 22px;
  height: 120px;
  border-bottom: 1px solid var(--line);
  /* Full HP is the dashed line at the top. */
  background:
    linear-gradient(90deg, var(--hair) 50%, transparent 0) 0 0 / 8px 1px
    repeat-x;
}
.full {
  position: absolute;
  inset-inline-end: 0;
  top: 2px;
  color: var(--muted);
  font-size: 11px;
}
.chart svg {
  width: 100%;
  height: 100%;
  overflow: visible;
}
polyline {
  fill: none;
  stroke: var(--text);
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.dot {
  position: absolute;
  width: 7px;
  height: 7px;
  translate: -50% -50%;
  border-radius: 50%;
  background: var(--bad);
}
.dot.heal {
  background: var(--good);
}
figcaption {
  position: absolute;
  inset: 100% 0 auto;
  display: flex;
  justify-content: space-between;
  padding-top: 4px;
  color: var(--muted);
  font-size: 12px;
}
/* Four narrow columns, as on a phone the lines still read as a list. */
.recap {
  table-layout: fixed;
  width: 100%;
  min-width: 0;
}
.recap td,
.recap th {
  padding-inline: 4px;
  white-space: normal;
  overflow-wrap: anywhere;
}
.recap th:nth-child(1) {
  width: 64px;
}
.recap th:nth-child(3) {
  width: 72px;
}
.recap th:nth-child(4) {
  width: 132px;
}
.short {
  display: none;
}
/* On a phone the HP before is its number alone, which leaves the skill room for its name. */
@media (width < 720px) {
  .recap th:nth-child(4) {
    width: 52px;
  }
  /* Still read aloud: the short heading is hidden from screen readers instead. */
  .recap .long {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .recap .short {
    display: inline;
  }
  .recap :deep(.track) {
    display: none;
  }
}
.recap small {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.damage {
  color: var(--bad);
  font-weight: 600;
}
.heal {
  color: var(--good);
  font-weight: 600;
}
.next {
  display: grid;
  gap: 2px;
  padding: 12px 14px;
  border-radius: 8px;
  background: var(--raise);
}
.next .kicker {
  color: var(--accent);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
