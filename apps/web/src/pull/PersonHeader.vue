<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { burstAligned, GCD_UPTIME_WARN, gcdUptime } from "../team";
import JobIcon from "../ui/JobIcon.vue";
import ProgressRing from "../ui/ProgressRing.vue";
import StatValue from "../ui/StatValue.vue";
import { usePull, usePullText } from "./context";

// The personal view's top: back to the team, the other members, then who this is and the headline numbers.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const emit = defineEmits<{ back: [] }>();
const { t } = useI18n();
const { number, percent, compact } = useFormat();
const { window, label, openPerson } = usePull();
const { jobOf, perSecond, deathCount } = usePullText();
const row = computed(() => props.analysis.row);
const uptime = computed(() => gcdUptime(props.analysis.idle));
const burst = computed(() => burstAligned(props.analysis.burst));
const sub = computed(() =>
  [
    props.analysis.pvp ? t("person.pvp") : "",
    row.value.level === undefined
      ? ""
      : row.value.level < 100
        ? t("person.synced", { level: row.value.level })
        : t("person.level", { level: row.value.level }),
    props.analysis.idle?.estimateMs === undefined
      ? ""
      : t("person.gcdEstimate", {
          s: (props.analysis.idle.estimateMs / 1000).toFixed(2),
        }),
  ]
    .filter(Boolean)
    .join("・"),
);
const deaths = computed(() => deathCount(row.value.player));
</script>

<template>
  <div class="person">
    <nav class="nav" :aria-label="t('nav.player')">
      <button type="button" class="link back" @click="emit('back')">
        ← {{ t("person.back") }}
      </button>
      <ul>
        <li v-for="r in window.rows" :key="r.player">
          <button
            type="button"
            class="member"
            :aria-pressed="r.player === row.player"
            @click="openPerson(r.player)"
          >
            <JobIcon :abbreviation="r.abbreviation" :size="20" />
            {{ label(r.player) }}
          </button>
        </li>
      </ul>
    </nav>
    <header class="head">
      <JobIcon :abbreviation="row.abbreviation" :size="52" />
      <div class="who">
        <h1 id="person" tabindex="-1">
          {{
            t("person.title", {
              player: label(row.player),
              job: jobOf(row.player),
            })
          }}
        </h1>
        <p v-if="sub" class="sub">{{ sub }}</p>
      </div>
      <div class="stats">
        <StatValue
          large
          label="DPS"
          :value="number(row.dps)"
          :sub="t('members.shareOf', { p: (row.share * 100).toFixed(1) })"
        />
        <StatValue
          large
          label="rDPS"
          :value="number(perSecond(row.damage - row.external + row.given))"
        />
        <StatValue
          v-if="uptime !== undefined"
          :label="t('members.gcd')"
          :value="percent(uptime)"
          :tone="uptime < GCD_UPTIME_WARN ? 'warn' : undefined"
        >
          <template #ring>
            <ProgressRing
              :value="uptime"
              :label="t('members.gcd')"
              :value-text="percent(uptime)"
              :size="44"
              :thickness="4"
              :tone="uptime < GCD_UPTIME_WARN ? 'warn' : 'accent'"
            />
          </template>
        </StatValue>
        <StatValue
          v-if="burst.total > 0"
          :label="t('burst.title')"
          :value="t('person.burstOf', { hit: burst.hit, total: burst.total })"
          :tone="burst.hit < burst.total ? 'warn' : undefined"
        >
          <template #ring>
            <ProgressRing
              :value="burst.hit"
              :max="burst.total"
              :label="t('burst.title')"
              :value-text="
                t('person.burstOf', { hit: burst.hit, total: burst.total })
              "
              :size="44"
              :thickness="4"
              :segments="Math.min(burst.total, 12)"
              :tone="burst.hit < burst.total ? 'warn' : 'good'"
            />
          </template>
        </StatValue>
      </div>
    </header>
    <div class="vitals">
      <StatValue
        tile
        :label="t('members.deaths')"
        :value="String(deaths)"
        :tone="deaths ? 'bad' : 'good'"
        :sub="deaths ? undefined : t('person.noDeath')"
      />
      <StatValue
        tile
        :label="t('members.taken')"
        :value="row.taken ? compact(row.taken) : '—'"
        :sub="
          row.taken
            ? t('person.perSecond', { n: number(perSecond(row.taken)) })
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
    </div>
  </div>
</template>

<style scoped>
.person {
  display: grid;
  gap: 16px;
}
.nav {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
}
.back {
  min-height: 32px;
}
ul {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.member {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  padding: 0 10px 0 6px;
  border-radius: 6px;
  color: var(--muted);
  font-size: 13px;
}
.member:hover {
  background: var(--raise);
  color: var(--text);
}
.member[aria-pressed="true"] {
  background: var(--soft);
  color: var(--text);
  font-weight: 600;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 16px;
}
.who {
  flex: 1 1 240px;
  min-width: 0;
}
h1 {
  font-size: 26px;
  font-weight: 700;
  line-height: 1.25;
}
h1:focus {
  outline: none;
}
.sub {
  margin: 2px 0 0;
  color: var(--muted);
  font-size: 13px;
}
.stats {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px 28px;
}
.vitals {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 8px;
}
</style>
