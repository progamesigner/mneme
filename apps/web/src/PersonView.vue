<script setup lang="ts">
import { computed, onMounted, ref, useTemplateRef, watch } from "vue";
import { Translation, useI18n } from "vue-i18n";
import { useFormat } from "./format";
import BurstTab from "./person/BurstTab.vue";
import JobChecks from "./person/JobChecks.vue";
import RotationTab from "./person/RotationTab.vue";
import SourcesTab from "./person/SourcesTab.vue";
import TabTip from "./person/TabTip.vue";
import type { PersonalAnalysis } from "./personal";
import { usePull, usePullText } from "./pull/context";
import { wipeTaken } from "./raidwides";
import {
  burstAligned,
  GCD_UPTIME_WARN,
  gcdUptime,
  type MemberMetric,
  memberScale,
} from "./team";
import PersonTimeline from "./timeline/PersonTimeline.vue";
import ContentCard from "./ui/ContentCard.vue";
import EstimateMark from "./ui/EstimateMark.vue";
import InfoTip from "./ui/InfoTip.vue";
import JobIcon from "./ui/JobIcon.vue";
import ProgressRing from "./ui/ProgressRing.vue";
import StackBar from "./ui/StackBar.vue";
import StatValue from "./ui/StatValue.vue";
import SwitchList from "./ui/SwitchList.vue";
import TabStrip from "./ui/TabStrip.vue";

// One member's page within a pull: who and the headline numbers, the DPS split, the job checks, their timeline,
// then burst, rotation and damage sources in tabs.
const props = defineProps<{
  analysis: PersonalAnalysis;
  // The members table's scale the member was opened from; undefined (a link opened directly) keeps role order.
  orderBy: MemberMetric | undefined;
}>();
const range = defineModel<[number, number] | undefined>("range", {
  required: true,
});
defineSlots<{ tools?: () => unknown }>();
const { t } = useI18n();
const { number, percent, compact, seconds } = useFormat();
const { window, label, openPerson, showDeath } = usePull();
const { jobOf, perSecond, deathCount } = usePullText();
const timeline = ref<InstanceType<typeof PersonTimeline>>();
defineExpose({
  focus: (fromMs: number, toMs: number) => timeline.value?.focus(fromMs, toMs),
});

const row = computed(() => props.analysis.row);
// Damage taken past wipe attacks, as the members table counts it.
const wiped = computed(() =>
  wipeTaken(window.value.raidwides, row.value.player),
);
const taken = computed(() => Math.max(0, row.value.taken - wiped.value));
const members = computed(() => {
  const rows = window.value.rows;
  if (props.orderBy === undefined) return rows;
  const order = memberScale(window.value, props.orderBy).map((s) => s.player);
  return [...rows].sort(
    (a, b) => order.indexOf(a.player) - order.indexOf(b.player),
  );
});
const here = computed(() =>
  members.value.findIndex((r) => r.player === row.value.player),
);
// The member shown is scrolled into the list's view; only the list scrolls, not the page.
const list = useTemplateRef<HTMLUListElement>("list");
const reveal = () => {
  const ul = list.value;
  const li = ul?.children[here.value];
  if (!ul || !(li instanceof HTMLElement)) return;
  ul.scrollLeft = li.offsetLeft - (ul.clientWidth - li.offsetWidth) / 2;
};
// The list is teleported into the band, which lays out a frame later.
onMounted(() => requestAnimationFrame(reveal));
watch(here, reveal, { flush: "post" });
const step = (by: number) => {
  const next = members.value[here.value + by];
  if (next) openPerson(next.player);
};

const level = computed(() =>
  row.value.level === undefined
    ? ""
    : row.value.level < 100
      ? t("person.synced", { level: row.value.level })
      : t("person.level", { level: row.value.level }),
);
const uptime = computed(() => gcdUptime(props.analysis.idle));
const burst = computed(() => burstAligned(props.analysis.burst));
const deaths = computed(() => deathCount(row.value.player));
const firstDeath = computed(() =>
  window.value.deaths.findIndex((d) => d.player === row.value.player),
);
const dps = computed(
  () =>
    memberScale(window.value, "dps").find((s) => s.player === row.value.player)
      ?.parts ?? [row.value.dps],
);
const rdps = computed(() =>
  perSecond(row.value.damage - row.value.external + row.value.given),
);

const tab = ref("burst");
const tabs = computed(() => [
  {
    key: "burst",
    label: t("person.tab.burst"),
    badge:
      burst.value.total && burst.value.hit < burst.value.total
        ? `${burst.value.hit}/${burst.value.total}`
        : undefined,
  },
  { key: "rotation", label: t("person.tab.rotation") },
  { key: "sources", label: t("person.tab.sources") },
]);
</script>

<template>
  <div class="person">
    <SwitchList
      band
      :prev-label="t('person.prev')"
      :next-label="t('person.next')"
      :has-prev="here > 0"
      :has-next="here < members.length - 1"
      @prev="step(-1)"
      @next="step(1)"
    >
      <ul
        ref="list"
        class="members"
        :aria-label="
          orderBy
            ? t('person.membersBy', { scale: t(`person.scale.${orderBy}`) })
            : t('person.members')
        "
      >
        <li v-for="m in members" :key="m.player">
          <button
            type="button"
            class="member"
            :aria-current="m.player === row.player ? 'page' : undefined"
            @click="openPerson(m.player)"
          >
            <JobIcon :abbreviation="m.abbreviation" :size="28" />
            {{ label(m.player) }}
          </button>
        </li>
      </ul>
    </SwitchList>

    <div class="top">
      <header class="head">
        <JobIcon
          class="title-icon"
          :abbreviation="row.abbreviation"
          :size="64"
        />
        <div class="who">
          <!-- A long title breaks after the separator; the job name stays whole. -->
          <h1 id="person" tabindex="-1">
            <Translation keypath="person.title">
              <template #player>{{ label(row.player) }}</template>
              <template #job
                ><wbr><span class="job">{{ jobOf(row.player) }}</span></template
              >
            </Translation>
          </h1>
          <p class="sub">
            <span v-if="analysis.pvp"
              >{{ t("person.pvp") }}{{ t("members.dpsSep") }}</span
            >{{ level
            }}<template v-if="analysis.idle?.estimateMs !== undefined"
              >{{ t("members.dpsSep") }}GCD
              <EstimateMark>{{
                t("seconds", {
                  s: (analysis.idle.estimateMs / 1000).toFixed(2),
                })
              }}</EstimateMark></template
            >
          </p>
        </div>
      </header>

      <section class="stats" :aria-label="t('person.numbers')">
        <StatValue
          v-if="uptime !== undefined"
          tile
          :label="t('members.gcd')"
          :value="percent(uptime)"
          :sub="t('person.idleSub', { s: seconds(analysis.idle?.idleMs ?? 0) })"
          :tone="uptime < GCD_UPTIME_WARN ? 'hold' : undefined"
        >
          <template #ring>
            <ProgressRing
              :value="uptime"
              :label="t('members.gcd')"
              :value-text="percent(uptime)"
              size="m"
              :tone="uptime < GCD_UPTIME_WARN ? 'hold' : 'accent'"
            />
          </template>
        </StatValue>
        <StatValue
          v-if="burst.total > 0"
          tile
          :label="t('burst.title')"
          :value="t('person.burstOf', { hit: burst.hit, total: burst.total })"
          :sub="
            burst.hit < burst.total
              ? t('person.burstMissed', { n: burst.total - burst.hit })
              : t('person.burstAll')
          "
          :tone="burst.hit < burst.total ? 'hold' : undefined"
        >
          <template #ring>
            <ProgressRing
              :value="burst.hit"
              :max="burst.total"
              :label="t('burst.title')"
              :value-text="
                t('person.burstOf', { hit: burst.hit, total: burst.total })
              "
              size="m"
              :segments="Math.min(burst.total, 12)"
              :tone="burst.hit < burst.total ? 'hold' : 'good'"
            />
          </template>
        </StatValue>
        <StatValue
          tile
          :opens="deaths > 0"
          :label="t('members.deaths')"
          :value="String(deaths)"
          :tone="deaths ? 'bad' : undefined"
          :sub="deaths ? t('person.deathRecap') : t('person.noDeath')"
          @open="showDeath(firstDeath)"
        />
        <StatValue
          tile
          :label="t('members.taken')"
          :value="taken ? compact(taken) : '—'"
          :sub="
            taken
              ? t(wiped ? 'person.perSecondNoWipe' : 'person.perSecond', {
                  n: number(perSecond(taken)),
                })
              : undefined
          "
        />
        <StatValue
          tile
          :label="t('members.healing')"
          :value="row.healing ? compact(row.healing) : '—'"
          :sub="
            row.healing
              ? t('members.overhealOf', {
                  p: percent(row.overheal / row.healing),
                })
              : undefined
          "
        />
      </section>

      <section class="split" :aria-label="t('person.dpsParts')">
        <p class="split-head">
          <span class="label">DPS</span>
          <b class="big">{{ number(row.dps) }}</b>
          <span class="share">{{
            t("members.shareOf", { p: (row.share * 100).toFixed(1) })
          }}</span>
          <span class="rdps">rDPS <b>{{ number(rdps) }}</b></span>
          <span class="end"
            ><InfoTip :label="t('person.dpsTipLabel')">{{
              t("person.dpsTip")
            }}</InfoTip></span
          >
        </p>
        <StackBar
          :segments="[
            { value: dps[0] ?? 0, tone: 'accent' },
            { value: dps[1] ?? 0, tone: 'accent', pale: true },
            { value: dps[2] ?? 0, tone: 'buff' },
          ]"
          :max="(dps[0] ?? 0) + (dps[1] ?? 0) + (dps[2] ?? 0)"
          :label="t('person.dpsParts')"
        />
        <ul class="legend">
          <li>
            <i class="own" aria-hidden="true"></i>{{ t("person.legendOwn") }}
            <b>{{ number(dps[0] ?? 0) }}</b>
          </li>
          <li>
            <i class="gained" aria-hidden="true"></i>{{
              t("members.legendGained")
            }}
            <b>+{{ number(dps[1] ?? 0) }}</b>
          </li>
          <li>
            <i class="given" aria-hidden="true"></i>{{
              t("members.legendGiven")
            }}
            <b>+{{ number(dps[2] ?? 0) }}</b>
          </li>
        </ul>
      </section>
    </div>

    <JobChecks :analysis="analysis" :range="range" @clear="range = undefined" />

    <PersonTimeline
      ref="timeline"
      v-model:range="range"
      :window="window"
      :analysis="analysis"
    >
      <template #tools><slot name="tools" /></template>
    </PersonTimeline>

    <ContentCard flush tag="section" :aria-label="t('person.details')">
      <TabStrip
        v-model="tab"
        :tabs="tabs"
        :label="t('person.details')"
        id-prefix="person"
      >
        <template #tools><TabTip :tab="tab" :analysis="analysis" /></template>
      </TabStrip>
      <div
        :id="`person-panel-${tab}`"
        role="tabpanel"
        :aria-labelledby="`person-tab-${tab}`"
        class="panel"
      >
        <BurstTab v-if="tab === 'burst'" :analysis="analysis" />
        <RotationTab v-else-if="tab === 'rotation'" :analysis="analysis" />
        <SourcesTab v-else :analysis="analysis" />
      </div>
    </ContentCard>
  </div>
</template>

<style scoped>
.person {
  container-type: inline-size;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  min-width: 0;
}
/* The name, the numbers, then the DPS parts; wide enough for the longest name and job, DPS sits beside the name. */
.top {
  --gap: 10px;
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-template-areas: "head" "stats" "split";
  gap: 24px;
}
.head {
  grid-area: head;
}
.stats {
  grid-area: stats;
}
.split {
  grid-area: split;
}
/* The columns of the five number cards: the name takes two, the DPS card the other three, whatever the name. */
@container (width >= 1040px) {
  .top {
    grid-template-columns: repeat(5, minmax(0, 1fr));
    grid-template-areas:
      "head head split split split"
      "stats stats stats stats stats";
    column-gap: var(--gap);
    align-items: center;
  }
  .head {
    margin-inline-end: calc(24px - var(--gap));
  }
}
/* The band is all nameplates, centered between the arrows; if they do not fit, it scrolls (arrows and keys too). */
.members {
  position: relative;
  display: flex;
  flex: 1;
  gap: 6px;
  min-width: 0;
  margin: 0;
  padding: 2px;
  overflow-x: auto;
  list-style: none;
  scrollbar-width: none;
}
.members::-webkit-scrollbar {
  display: none;
}
.members > :first-child {
  margin-inline-start: auto;
}
.members > :last-child {
  margin-inline-end: auto;
}
/* Sized so eight plates with six-character names fit the band at 1280. */
.member {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  box-sizing: border-box;
  min-height: var(--hit);
  padding: 0 10px 0 3px;
  border: 2px solid var(--hair);
  border-radius: 10px;
  background: var(--panel);
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
}
.member[aria-current] {
  border-color: var(--text);
}
.head {
  display: flex;
  align-items: center;
  gap: 20px;
}
/* A phone has the name alone, as its board. */
@media (width < 720px) {
  .title-icon {
    display: none;
  }
}
.who {
  display: grid;
  gap: 4px;
  min-width: 0;
}
h1 {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
  scroll-margin-top: 88px;
}
.job {
  white-space: nowrap;
}
h1:focus {
  outline: none;
}
.sub {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
.stats {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 150px), 1fr));
  gap: var(--gap);
}
.stats > * {
  padding: 10px 12px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--panel);
}
/* A phone: the two ringed numbers share the first line, the other three the second. */
@media (width < 640px) {
  .stats {
    grid-template-columns: repeat(6, minmax(0, 1fr));
    gap: 8px;
  }
  .stats > * {
    grid-column: span 2;
    padding: 8px 10px;
  }
  .stats > :has(.ring) {
    grid-column: span 3;
  }
  .stats :deep(.ring),
  .stats :deep(.ring progress) {
    width: 34px;
    height: 34px;
  }
}
.split {
  display: grid;
  gap: 10px;
  padding: 16px 20px;
  border: var(--bw) solid var(--line);
  border-radius: 12px;
  background: var(--panel);
}
.split :deep(.stack) {
  height: 14px;
}
/* DPS, then rDPS right after it; the (i) at the far end. */
.split-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 6px;
  margin: 0;
}
.split-head .end {
  margin-inline-start: auto;
  align-self: center;
}
.label {
  color: var(--muted);
  font-size: var(--fs-label);
  font-weight: 600;
}
.big {
  font-size: 24px;
  font-variant-numeric: tabular-nums;
}
.share {
  color: var(--muted);
  font-size: 14px;
}
.rdps {
  margin-inline-start: 22px;
  color: var(--buff);
  font-size: 13px;
}
.rdps b {
  font-size: 20px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: 13px;
}
.legend b {
  font-weight: 400;
  font-variant-numeric: tabular-nums;
}
.legend i {
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-inline-end: 6px;
  border-radius: 2px;
  vertical-align: -1px;
}
.own {
  background: var(--accent);
}
.gained {
  background: color-mix(in srgb, var(--accent) 40%, var(--panel));
}
.given {
  background: var(--buff);
}
.panel {
  padding: 12px 16px 16px;
}
</style>
