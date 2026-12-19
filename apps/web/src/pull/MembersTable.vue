<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { FileWindow, ReportRow } from "../report";
import { useStale } from "../stale";
import {
  GCD_UPTIME_WARN,
  type MemberCheck,
  pullDps,
  type SortKey,
  sortMembers,
} from "../team";
import type { FightTrend } from "../trends";
import InfoTip from "../ui/InfoTip.vue";
import JobIcon from "../ui/JobIcon.vue";
import ProgressRing from "../ui/ProgressRing.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import { usePull, usePullText } from "./context";

// The members of the pull, sortable by any number column; a member's button opens the personal view.
const props = defineProps<{
  fight: FightTrend<FileWindow> | undefined;
  checks: readonly MemberCheck[];
  showBuffs: boolean;
  splitIds: boolean;
}>();
const { t } = useI18n();
const { number, percent, compact } = useFormat();
const { window, label, openPerson } = usePull();
const { jobOf, perSecond, deathCount } = usePullText();
const staleOf = useStale();

const sortKey = ref<SortKey>("dps");
const sortDir = ref<"ascending" | "descending">("descending");
const COLUMNS: readonly { key: SortKey; label: string; tip?: string }[] = [
  { key: "dps", label: "DPS" },
  { key: "adps", label: "aDPS", tip: "members.adpsTip" },
  { key: "ndps", label: "nDPS", tip: "members.ndpsTip" },
  { key: "rdps", label: "rDPS", tip: "members.rdpsTip" },
];
const MORE = ["gcd", "deaths", "taken", "healing"] as const;
const uptimeOf = (player: number) =>
  props.checks.find((c) => c.player === player)?.uptime;
// Members by their shown label (numbers in numeric order) for the member column.
const labelOrder = computed(() => {
  const sorted = [...window.value.rows].sort((a, b) =>
    label(a.player).localeCompare(label(b.player), undefined, {
      numeric: true,
    }),
  );
  return new Map(sorted.map((r, i) => [r.player, i]));
});
const value = (key: SortKey) => (row: ReportRow) => {
  switch (key) {
    case "player":
      return labelOrder.value.get(row.player);
    case "dps":
      return row.dps;
    case "adps":
      return perSecond(row.damage - row.single);
    case "ndps":
      return perSecond(row.damage - row.external);
    case "rdps":
      return perSecond(row.damage - row.external + row.given);
    case "gcd":
      return uptimeOf(row.player);
    case "deaths":
      return deathCount(row.player);
    case "taken":
      return row.taken;
    case "healing":
      return row.healing;
  }
};
const rows = computed(() =>
  sortMembers(window.value.rows, value(sortKey.value), sortDir.value),
);
const sortBy = (key: SortKey) => {
  sortDir.value =
    sortKey.value !== key
      ? key === "player"
        ? "ascending"
        : "descending"
      : sortDir.value === "ascending"
        ? "descending"
        : "ascending";
  sortKey.value = key;
};
const sortStatus = computed(() =>
  t("members.sorted", {
    column:
      COLUMNS.find((c) => c.key === sortKey.value)?.label ??
      t(`members.${sortKey.value}`),
    direction: t(`members.${sortDir.value}`),
  }),
);
const buffColumns = computed(() =>
  (props.splitIds ? window.value.partyBuffs : window.value.mergedBuffs).map(
    (c) => c.name,
  ),
);
// Each pull's DPS for one member as bar heights; the shown pull stands out.
const history = (player: number) => {
  const values = pullDps(props.fight, player);
  const top = Math.max(...values.map((v) => v ?? 0), 1);
  // The place of the shown pull among the fight's pulls: a shared pull keeps its number but is the only one.
  const shown =
    props.fight?.pulls.findIndex((p) => p.window.key === window.value.key) ??
    -1;
  const own = values[shown === -1 ? 0 : shown];
  const rank =
    own === undefined
      ? undefined
      : values.filter((v) => (v ?? 0) > own).length + 1;
  // Pulls computed by an older analysis version are striped and named in the label.
  const bars = values.map((v, i) => {
    const file = props.fight?.pulls[i]?.window.file;
    return {
      key: i,
      height: v === undefined ? 0 : Math.max(2, (v / top) * 100),
      now: i === shown,
      stale: file !== undefined && staleOf(file) !== undefined,
    };
  });
  return {
    bars,
    label: [
      rank === undefined
        ? t("members.historyNone")
        : t("members.historyRank", { n: values.length, rank }),
      bars.some((b) => b.stale) ? t("stale.history") : "",
    ]
      .filter(Boolean)
      .join(t("sentenceSep")),
  };
};
</script>

<template>
  <div class="members-region">
    <p class="visually-hidden" role="status">{{ sortStatus }}</p>
    <div class="mobile-sort">
      <label>
        {{ t("table.sort") }}
        <select v-model="sortKey">
          <option value="player">{{ t("members.member") }}</option>
          <option v-for="c in COLUMNS" :key="c.key" :value="c.key">
            {{ c.label }}
          </option>
          <option v-for="k in MORE" :key="k" :value="k">
            {{ t(`members.${k}`) }}
          </option>
        </select>
      </label>
      <label>
        {{ t("table.direction") }}
        <select v-model="sortDir">
          <option value="descending">{{ t("members.descending") }}</option>
          <option value="ascending">{{ t("members.ascending") }}</option>
        </select>
      </label>
    </div>
    <ScrollRegion cards :label="t('pull.tab.members')">
      <table class="data members">
        <thead>
          <tr>
            <th
              scope="col"
              :aria-sort="sortKey === 'player' ? sortDir : undefined"
            >
              <button type="button" class="sort" @click="sortBy('player')">
                {{ t("members.member") }}
              </button>
            </th>
            <th
              v-for="c in COLUMNS"
              :key="c.key"
              scope="col"
              class="num"
              :aria-sort="sortKey === c.key ? sortDir : undefined"
            >
              <span class="head">
                <button type="button" class="sort" @click="sortBy(c.key)">
                  {{ c.label }}
                </button>
                <InfoTip
                  v-if="c.tip"
                  :label="t('members.tipOf', { name: c.label })"
                >
                  {{ t(c.tip) }}
                </InfoTip>
              </span>
            </th>
            <th
              v-for="k in MORE"
              :key="k"
              scope="col"
              :class="{ num: k !== 'gcd' }"
              :aria-sort="sortKey === k ? sortDir : undefined"
            >
              <span class="head">
                <button type="button" class="sort" @click="sortBy(k)">
                  {{ t(`members.${k}`) }}
                </button>
                <InfoTip
                  v-if="k === 'healing' && window.hot > 0"
                  :label="t('members.tipOf', { name: t('members.healing') })"
                >
                  {{ t("hot", { amount: number(window.hot) }) }}
                </InfoTip>
              </span>
            </th>
            <th scope="col">{{ t("members.history") }}</th>
            <template v-if="showBuffs">
              <th
                v-for="(name, i) in buffColumns"
                :key="i"
                scope="col"
                class="num"
              >
                {{ name }}
              </th>
            </template>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.player">
            <th scope="row">
              <button
                :id="`member-${row.player}`"
                type="button"
                class="member"
                @click="openPerson(row.player)"
              >
                <JobIcon :abbreviation="row.abbreviation" :size="24" />
                <span class="who">
                  <span class="name">{{ label(row.player) }}</span>
                  <small>{{ jobOf(row.player) }}</small>
                </span>
              </button>
            </th>
            <td :data-label="'DPS'" class="num">
              <b>{{ number(row.dps) }}</b>
              <small>{{
                t("members.shareOf", { p: (row.share * 100).toFixed(1) })
              }}</small>
            </td>
            <td :data-label="'aDPS'" class="num muted">
              {{ number(perSecond(row.damage - row.single)) }}
            </td>
            <td :data-label="'nDPS'" class="num muted">
              {{ number(perSecond(row.damage - row.external)) }}
            </td>
            <td :data-label="'rDPS'" class="num muted">
              {{ number(perSecond(row.damage - row.external + row.given)) }}
            </td>
            <td :data-label="t('members.gcd')">
              <span v-if="uptimeOf(row.player) !== undefined" class="gcd">
                <ProgressRing
                  :value="uptimeOf(row.player) ?? 0"
                  :label="t('members.gcd')"
                  :value-text="percent(uptimeOf(row.player) ?? 0)"
                  :size="20"
                  :thickness="2.5"
                  :tone="
                    (uptimeOf(row.player) ?? 1) < GCD_UPTIME_WARN
                      ? 'warn'
                      : 'accent'
                  "
                />
                {{ ((uptimeOf(row.player) ?? 0) * 100).toFixed(1) }}%
              </span>
              <span v-else class="muted">—</span>
            </td>
            <td
              :data-label="t('members.deaths')"
              class="num"
              :class="{ dead: deathCount(row.player) }"
            >
              {{ deathCount(row.player) || "—" }}
            </td>
            <td :data-label="t('members.taken')" class="num">
              {{ row.taken ? compact(row.taken) : "—" }}
            </td>
            <td :data-label="t('members.healing')" class="num">
              <template v-if="row.healing">
                {{ compact(row.healing) }}
                <small>{{
                  t("members.overhealOf", {
                    p: percent(row.overheal / row.healing),
                  })
                }}</small>
              </template>
              <template v-else>—</template>
            </td>
            <td :data-label="t('members.history')">
              <span
                class="history"
                role="img"
                :aria-label="history(row.player).label"
              >
                <span
                  v-for="b in history(row.player).bars"
                  :key="b.key"
                  :class="{ now: b.now, stale: b.stale }"
                  :style="{ height: `${b.height}%` }"
                ></span>
              </span>
            </td>
            <template v-if="showBuffs">
              <td
                :data-label="buffColumns[i]"
                v-for="(b, i) in splitIds ? row.buffs : row.mergedBuffs"
                :key="i"
                class="num"
              >
                {{ b > 0 ? percent(b) : "—" }}
              </td>
            </template>
          </tr>
        </tbody>
      </table>
    </ScrollRegion>
    <p v-if="window.givenOutside > 0" class="note foot">
      {{
        t("members.givenOutside", {
          dps: number(perSecond(window.givenOutside)),
        })
      }}
    </p>
  </div>
</template>

<style scoped>
.members-region {
  container: members / inline-size;
}
.mobile-sort {
  display: none;
}
@container members (width < 440px) {
  .mobile-sort {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    padding: 12px;
  }
  .mobile-sort label {
    display: grid;
    gap: 4px;
    min-inline-size: 0;
    flex: 1 1 120px;
    color: var(--muted);
    font-size: 12px;
  }
  .mobile-sort select {
    inline-size: 100%;
    min-block-size: 44px;
  }
  .members tbody tr {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .members tbody th {
    grid-column: 1 / -1;
  }
  .member {
    inline-size: 100%;
    min-block-size: 44px;
  }
}

.members th,
.members td {
  vertical-align: middle;
}
.head {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}
.sort {
  color: inherit;
  font: inherit;
}
.sort:hover {
  color: var(--text);
}
[aria-sort] .sort {
  color: var(--text);
}
[aria-sort="ascending"] .sort::after {
  content: " ↑";
}
[aria-sort="descending"] .sort::after {
  content: " ↓";
}
.member {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 36px;
  padding-inline-end: 8px;
  text-align: start;
}
td small {
  display: block;
  color: var(--muted);
  font-size: 12px;
}
.who {
  display: grid;
  line-height: 1.25;
}
.name {
  font-weight: 600;
}
.member:hover .name {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
.who small {
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
.gcd {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
}
.dead {
  color: var(--bad);
  font-weight: 600;
}
.history {
  display: inline-flex;
  align-items: flex-end;
  gap: 2px;
  height: 22px;
}
.history span {
  width: 4px;
  border-radius: 1px;
  background: var(--line);
}
.history .now {
  background: var(--accent);
}
.history .stale {
  background: repeating-linear-gradient(
    180deg,
    var(--warn) 0 2px,
    transparent 2px 4px
  );
}
.history .now.stale {
  outline: 1px solid var(--accent);
}
.foot {
  padding: 8px 16px 12px;
}
</style>
