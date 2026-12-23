<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { wipeAttacks } from "../raidwides";
import {
  GCD_UPTIME_WARN,
  type MemberCheck,
  type MemberMetric,
  memberScale,
} from "../team";
import { clock } from "../timeline";
import EstimateMark from "../ui/EstimateMark.vue";
import EventMark from "../ui/EventMark.vue";
import InfoTip from "../ui/InfoTip.vue";
import JobIcon from "../ui/JobIcon.vue";
import NotLogged from "../ui/NotLogged.vue";
import ProgressRing from "../ui/ProgressRing.vue";
import StackBar from "../ui/StackBar.vue";
import { usePull, usePullText } from "./context";

// One row per member on one scale: a bar on a scale shared by every row, the number, and the scale's two
// details; the order follows the scale. A member's button opens their page.
const props = defineProps<{
  metric: MemberMetric;
  range: readonly [number, number] | undefined;
  checks: readonly MemberCheck[];
  showBuffs: boolean;
  splitIds: boolean;
}>();
const { t } = useI18n();
const { number, percent, compact, skillName } = useFormat();
const { window, label, openPerson } = usePull();
const { jobOf, perSecond, abbreviationOf } = usePullText();

const scale = computed(() =>
  memberScale(window.value, props.metric, props.range),
);
// Damage taken leaves wipe attacks out; the note under the table names them.
const wipes = computed(() => [
  ...new Set(
    wipeAttacks(window.value.raidwides).map((r) =>
      skillName(r.actionId, r.action),
    ),
  ),
]);
// The bars share one scale: the longest bar, which for DPS includes the damage given to others.
const max = computed(() =>
  Math.max(0, ...scale.value.map((s) => s.parts.reduce((a, b) => a + b, 0))),
);
// Each part's look, shared by the bars and the legend so the two always match.
const LOOKS = {
  dps: [
    { tone: "accent", key: "legendOwn" },
    { tone: "accent", pale: true, key: "legendGained" },
    { tone: "buff", key: "legendGiven" },
  ],
  taken: [
    { tone: "hold", key: "legendRaid" },
    { tone: "hold", pale: true, key: "legendOther" },
  ],
  // Overheal is an estimate, so its part is striped.
  heal: [
    { tone: "good", key: "legendHeal" },
    { tone: "good", striped: true, estimate: true, key: "legendOverheal" },
  ],
} as const;
type Look = {
  tone: "accent" | "hold" | "good" | "buff";
  key: string;
  pale?: boolean;
  striped?: boolean;
  estimate?: boolean;
};
const looks = computed<readonly Look[]>(() => LOOKS[props.metric]);
const segments = (parts: readonly number[]) =>
  parts.map((value, i) => {
    const look = looks.value[i] ?? looks.value[0];
    return {
      value,
      tone: look?.tone ?? "accent",
      pale: look?.pale ?? false,
      striped: look?.striped ?? false,
    };
  });
const uptimeOf = (player: number) =>
  props.checks.find((c) => c.player === player)?.uptime;
const deathsOf = (player: number) =>
  window.value.deaths.filter((d) => d.player === player && !d.afterEnd).length;
const rowOf = (player: number) =>
  window.value.rows.find((r) => r.player === player);
// Only DPS can be counted over a part of the pull; the other scales say they cover all of it.
const rangeNote = computed(() => {
  const r = props.range;
  if (!r) return undefined;
  return props.metric === "dps"
    ? t("members.onlyRange", { range: `${clock(r[0])}–${clock(r[1])}` })
    : t("members.wholePull");
});
// A range has DPS alone, with no buff split, so its bars have one part and need no legend.
const legend = computed(() =>
  props.metric === "dps" && props.range
    ? []
    : looks.value.map((l) => ({ ...l, label: t(`members.${l.key}`) })),
);
const heads = computed(() => {
  if (props.metric === "taken")
    return [
      t("members.takenHead"),
      t("members.biggestHead"),
      t("members.mitigatedHead"),
    ];
  if (props.metric === "heal")
    return [t("members.healHead"), "", t("members.perSecond")];
  return [`DPS${t("members.dpsSep")}rDPS`, "", t("members.gcd")];
});
const buffColumns = computed(() =>
  (props.splitIds ? window.value.partyBuffs : window.value.mergedBuffs).map(
    (c) => c.name,
  ),
);
// A member's buff coverage per column, for the columns and the phone's line under the bar.
const sharesOf = (player: number) =>
  (props.splitIds ? rowOf(player)?.buffs : rowOf(player)?.mergedBuffs) ?? [];
const coverage = (player: number) =>
  buffColumns.value.map((name, i) => {
    const b = sharesOf(player)[i] ?? 0;
    return `${name} ${b > 0 ? percent(b) : "—"}`;
  });
const OLD = "members.oldAnalysis";
// A click anywhere on a row opens the member, unless it landed on another control in the row.
const rowClick = (player: number, event: MouseEvent) => {
  const hit = (event.target as Element).closest("button, a");
  if (!hit || hit.id === `member-${player}`) openPerson(player);
};
</script>

<template>
  <div class="members-region">
    <div v-if="rangeNote" class="above">
      <span
        v-if="rangeNote"
        class="scope"
        :class="{ ranged: metric === 'dps' }"
        >{{
          rangeNote
        }}</span
      >
    </div>
    <table class="members" :class="metric">
      <thead>
        <tr>
          <th scope="col" class="lead">{{ t("members.member") }}</th>
          <th scope="col" class="bar-col">
            <span class="visually-hidden">{{ heads[0] }}</span>
            <ul v-if="legend.length" class="legend" aria-hidden="true">
              <li v-for="l in legend" :key="l.key">
                <span
                  class="swatch"
                  :class="[l.tone, { pale: l.pale, striped: l.striped }]"
                  aria-hidden="true"
                ></span><EstimateMark v-if="l.estimate">{{
                  l.label
                }}</EstimateMark><template v-else>{{ l.label }}</template>
              </li>
            </ul>
          </th>
          <th v-if="metric === 'dps'" scope="col" class="num value-head">
            DPS<span aria-hidden="true">{{ t("members.dpsSep") }}</span
            ><span class="rdps">rDPS</span>
            <InfoTip :label="t('members.rdpsTipLabel')">{{
              t("members.rdpsTip")
            }}</InfoTip>
          </th>
          <th v-else scope="col" class="num value-head">{{ heads[0] }}</th>
          <th v-if="heads[1]" scope="col" class="num">{{ heads[1] }}</th>
          <th scope="col" class="num">{{ heads[2] }}</th>
          <template v-if="showBuffs && metric === 'dps'">
            <th
              v-for="(name, i) in buffColumns"
              :key="i"
              scope="col"
              class="num buff"
            >
              {{ name }}
            </th>
          </template>
          <th scope="col" class="go"><span class="visually-hidden">›</span></th>
        </tr>
      </thead>
      <tbody>
        <tr
          v-for="s in scale"
          :key="s.player"
          @click="rowClick(s.player, $event)"
        >
          <th scope="row" class="lead">
            <button
              :id="`member-${s.player}`"
              type="button"
              class="member"
              @click.stop="openPerson(s.player)"
            >
              <JobIcon :abbreviation="abbreviationOf(s.player)" :size="34" />
              <span class="who" :title="jobOf(s.player)">
                <span class="name">{{ label(s.player) }}</span>
                <span class="visually-hidden">{{ jobOf(s.player) }}</span>
              </span>
              <span
                v-if="deathsOf(s.player)"
                class="deaths"
                :title="t('members.deathCount', { n: deathsOf(s.player) })"
              >
                <EventMark
                  v-for="n in Math.min(3, deathsOf(s.player))"
                  :key="n"
                  kind="death"
                />
                <span class="visually-hidden">{{
                  t("members.deathCount", { n: deathsOf(s.player) })
                }}</span>
                <small v-if="deathsOf(s.player) > 3" aria-hidden="true"
                  >+{{ deathsOf(s.player) - 3 }}</small
                >
              </span>
            </button>
          </th>
          <td class="bar-col">
            <StackBar
              :segments="segments(s.parts)"
              :max="max"
              :label="heads[0] ?? ''"
            />
          </td>
          <td class="num value">
            <template v-if="metric === 'dps'">
              <b>{{ number(s.value) }}</b>
              <small v-if="s.rdps !== undefined" class="rdps"
                ><span class="visually-hidden">rDPS </span>{{
                  number(s.rdps)
                }}</small
              >
              <small v-else
                ><NotLogged :reason="t('members.rdpsRange')" /></small
              >
            </template>
            <template v-else-if="metric === 'taken'">
              <b>{{ s.value ? compact(s.value) : "—" }}</b>
              <small v-if="!s.raidwides"><NotLogged :reason="t(OLD)" /></small>
              <small v-else-if="s.raidwides.hits" class="raid">{{
                t("members.raidOf", { amount: compact(s.raidwides.damage) })
              }}</small>
            </template>
            <template v-else>
              <b>{{ s.value ? compact(s.value) : "—" }}</b>
              <small v-if="s.value"
                ><EstimateMark>{{
                  t("members.overhealOf", {
                    p: percent((rowOf(s.player)?.overheal ?? 0) / s.value),
                  })
                }}</EstimateMark></small
              >
            </template>
          </td>
          <td v-if="metric === 'taken'" class="num" :data-label="heads[1]">
            <NotLogged v-if="!s.raidwides" :reason="t(OLD)" />
            <template v-else-if="s.raidwides.biggest">
              <b>{{ compact(s.raidwides.biggest.damage) }}</b>
              <small>{{
                skillName(
                  s.raidwides.biggest.actionId,
                  s.raidwides.biggest.action,
                )
              }}</small>
            </template>
            <span v-else class="muted">—</span>
          </td>
          <td class="num" :data-label="heads[2]">
            <template v-if="metric === 'dps'">
              <span v-if="uptimeOf(s.player) !== undefined" class="gcd">
                <ProgressRing
                  :value="uptimeOf(s.player) ?? 0"
                  :label="t('members.gcd')"
                  :value-text="percent(uptimeOf(s.player) ?? 0)"
                  size="s"
                  :tone="
                    (uptimeOf(s.player) ?? 1) < GCD_UPTIME_WARN
                      ? 'hold'
                      : 'accent'
                  "
                />
                {{ percent(uptimeOf(s.player) ?? 0) }}
              </span>
              <span v-else class="muted">—</span>
            </template>
            <template v-else-if="metric === 'taken'">
              <NotLogged v-if="!s.raidwides" :reason="t(OLD)" />
              <span v-else-if="s.raidwides.hits" class="gcd">
                <ProgressRing
                  :value="s.raidwides.mitigated / s.raidwides.hits"
                  :label="t('members.mitigatedHead')"
                  :value-text="
                    t('members.mitigatedOf', {
                      n: s.raidwides.mitigated,
                      hits: s.raidwides.hits,
                    })
                  "
                  size="s"
                />
                {{
                  t("members.mitigatedOf", {
                    n: s.raidwides.mitigated,
                    hits: s.raidwides.hits,
                  })
                }}
              </span>
              <span v-else class="muted">—</span>
            </template>
            <template v-else>{{
              s.value ? number(perSecond(s.value)) : "—"
            }}</template>
          </td>
          <template v-if="showBuffs && metric === 'dps'">
            <td v-for="(b, i) in sharesOf(s.player)" :key="i" class="num buff">
              {{ b > 0 ? percent(b) : "—" }}
            </td>
            <td class="buff-line">
              <template v-for="(c, i) in coverage(s.player)" :key="i"
                ><template v-if="i">{{ t("members.coverageSep") }}</template
                ><span>{{ c }}</span></template
              >
            </td>
          </template>
          <td class="go" aria-hidden="true">›</td>
        </tr>
      </tbody>
    </table>
    <p v-if="window.givenOutside > 0 && metric === 'dps'" class="note foot">
      {{
        t("members.givenOutside", {
          dps: number(perSecond(window.givenOutside)),
        })
      }}
    </p>
    <p v-if="wipes.length && metric === 'taken'" class="note foot">
      {{ t("members.wipeNote", { names: wipes.join(t("listSep")) }) }}
    </p>
  </div>
</template>

<style scoped>
/* relative: hidden labels inside are positioned here, not past the page edge. */
.members-region {
  position: relative;
  container: members / inline-size;
  overflow-x: auto;
}
.above {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  padding: 12px 16px 0;
}
.scope {
  color: var(--muted);
  font-size: 13px;
}
.scope.ranged {
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--soft);
  color: var(--accent);
  font-weight: 600;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 14px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: 12px;
}
.legend li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.swatch {
  width: 10px;
  height: 10px;
  border-radius: 2px;
  background: var(--tone);
  &.accent {
    --tone: var(--accent);
  }
  &.hold {
    --tone: var(--hold);
  }
  &.good {
    --tone: var(--good);
  }
  &.buff {
    --tone: var(--buff);
  }
  /* The same shade and stripes as StackBar's parts. */
  &.pale {
    background: color-mix(in srgb, var(--tone) 40%, var(--panel));
  }
  &.striped {
    background: repeating-linear-gradient(
      135deg,
      var(--tone) 0 3px,
      color-mix(in srgb, var(--tone) 35%, transparent) 3px 6px
    );
  }
}
.rdps,
td.value small.rdps {
  color: var(--buff);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
thead th {
  padding: 10px 8px;
  border-bottom: var(--bw) solid var(--hair);
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  text-align: start;
  white-space: nowrap;
}
th.num,
td.num {
  text-align: end;
}
tbody tr {
  border-bottom: var(--bw) solid var(--hair);
  cursor: pointer;
}
tbody tr:last-child {
  border-bottom: 0;
}
tbody tr:hover {
  background: var(--raise);
}
tbody th,
tbody td {
  padding: 6px 8px;
  vertical-align: middle;
}
tbody th {
  font-weight: inherit;
  text-align: start;
}
.lead {
  padding-inline-start: 16px;
}
.member {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: var(--hit);
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: start;
}
.who {
  display: grid;
  line-height: 1.25;
}
.name {
  font-weight: 600;
  white-space: nowrap;
}
.member:hover .name {
  color: var(--accent);
  text-decoration: underline;
}

.deaths {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--bad);
  font-size: 11px;
}
/* As the board: the bar takes most of the row; the name keeps only what it needs. */
.bar-col {
  width: 60%;
  min-width: 80px;
}
td.bar-col :deep(.stack) {
  height: 12px;
}
.value b,
td.num b {
  display: block;
  font-size: 15px;
}
td.num small {
  display: block;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
}
small.raid {
  color: var(--hold);
}
.gcd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.muted {
  color: var(--muted);
}
.go {
  width: 24px;
  padding-inline-end: 16px;
  color: var(--muted);
  font-size: 18px;
  text-align: end;
}
.buff {
  color: var(--muted);
}
/* The coverage columns' phone form, a line under the bar; the columns show it on wider tables. */
.buff-line {
  display: none;
}
.foot {
  padding: 12px 16px;
  border-top: var(--bw) solid var(--hair);
}
/* Narrow: name and bar on one line each, the number at the end, the scale's details below the bar. */
@container members (width < 560px) {
  /* The header keeps the legend and the number's name, as the phone board. */
  thead tr {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 8px;
    padding: 0 16px;
    border-bottom: var(--bw) solid var(--hair);
  }
  thead th {
    display: none;
  }
  thead th.bar-col,
  thead th.value-head {
    display: block;
    width: auto;
    min-width: 0;
    padding: 10px 0;
    border: 0;
    white-space: normal;
  }
  thead th.value-head {
    padding-inline-end: 32px;
  }
  tbody tr {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto 24px;
    align-items: center;
    column-gap: 8px;
    padding: 6px 12px 8px 0;
  }
  tbody th {
    grid-column: 1;
    padding-block: 0;
  }
  tbody td {
    padding: 0;
  }
  td.bar-col {
    grid-column: 1;
    grid-row: 2;
    width: auto;
    padding-inline-start: 54px;
  }
  td.value {
    grid-column: 2;
    grid-row: 1 / 3;
  }
  td.go {
    grid-column: 3;
    grid-row: 1 / 3;
    padding: 0;
  }
  /* The details sit under the bar, each prefixed with its column's name. */
  td.num:not(.value) {
    grid-column: 1 / 3;
    /* Clear of the bar above: the rings are taller than the line of text. */
    margin-block-start: 6px;
    padding-inline-start: 54px;
    color: var(--muted);
    font-size: 12px;
    text-align: start;
  }
  td.num:not(.value)::before {
    content: attr(data-label) " ";
    margin-inline-end: 6px;
  }
  td.num:not(.value) b,
  td.num:not(.value) small {
    display: inline;
    font-size: 12px;
    margin-inline-end: 6px;
  }
  td.buff {
    display: none;
  }
  td.buff-line {
    display: block;
    grid-column: 1 / 3;
    margin-block-start: 4px;
    padding-inline-start: 54px;
    color: var(--muted);
    font-size: 12px;
  }
  td.buff-line span {
    white-space: nowrap;
  }
  /* DPS rows on a phone: no GCD line under the bar. */
  .dps td.num:not(.value) {
    display: none;
  }
}
</style>
