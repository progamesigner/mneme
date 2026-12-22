<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { VERIFIED } from "../rotation/jobs";
import type { Count, RuleResult, WindowResult } from "../rotation/windows";
import ScrollRegion from "../ui/ScrollRegion.vue";

// The job's own buff windows: each window down, its GCD count and expected actions across (actual / expected).
const props = defineProps<{
  analysis: PersonalAnalysis;
  // Windows already shown with their party buff window; a rule left with none is not listed again.
  matched?: (r: RuleResult, w: WindowResult) => boolean;
}>();
const { t } = useI18n();
const { elapsed, skillName, jobName } = useFormat();
const { review } = usePull();
const checks = computed(() => {
  const all = props.analysis.jobWindows;
  const matched = props.matched;
  if (!Array.isArray(all)) return all;
  return all.flatMap((r) => {
    if (r.windows.length === 0) return [];
    if (!matched) return [{ ...r, whole: true }];
    const windows = r.windows.filter((w) => !matched(r, w));
    if (r.windows.length && !windows.length) return [];
    return [{ ...r, windows, whole: windows.length === r.windows.length }];
  });
});
const groupName = (g: { actions: readonly number[]; per: number }) => {
  const names = g.actions.map((id) => skillName(id, ""));
  return names.length === 1
    ? (names[0] ?? "")
    : t("rotation.anyOf", { name: names[0] ?? "", n: g.per });
};
const tone = (c: Count, counted: boolean) =>
  !counted || c.expected === 0
    ? "muted"
    : c.actual >= c.expected
      ? "good"
      : "hold";
// At-most groups (LimitedActions) warn when used more often than allowed.
const limitTone = (c: Count, counted: boolean) =>
  !counted ? "muted" : c.actual > c.expected ? "hold" : "good";
const hasWrong = (r: RuleResult) =>
  r.windows.some((w) => w.wrong !== undefined);
// A window where every expected action landed: on a phone its groups fold into one line.
const missedAny = (r: RuleResult, w: RuleResult["windows"][number]) =>
  w.state === "counted" &&
  w.groups.some((g, i) =>
    r.rule.expect?.[i]?.limit ? g.actual > g.expected : g.actual < g.expected,
  );
const titleOf = (r: RuleResult) =>
  r.rule.actionId === 0
    ? t(`rotation.rule.${r.rule.key}`)
    : skillName(r.rule.actionId, r.rule.key);
// Rules with no window at all in this pull are named together on one line instead of one section each.
const absent = computed(() => {
  const all = props.analysis.jobWindows;
  return Array.isArray(all)
    ? all.filter((r) => r.windows.length === 0).map(titleOf)
    : [];
});
</script>

<template>
  <div class="windows">
    <p
      v-if="checks === 'pvp' || (analysis.pvp && checks === undefined)"
      class="note"
    >
      {{ t("rotation.pvp") }}
    </p>
    <p v-else-if="checks === undefined" class="note">
      {{ t("rotation.none", { job: jobName(analysis.row.abbreviation) }) }}
    </p>
    <p v-else-if="checks === 'synced'" class="note">
      {{ t("rotation.synced", { level: analysis.row.level ?? 0 }) }}
    </p>
    <template v-else>
      <p v-if="absent.length" class="note">
        {{ t("rotation.absent", { names: absent.join(t("listSep")) }) }}
      </p>
      <section
        v-for="r in checks"
        :key="r.rule.key"
        class="rule"
        :aria-labelledby="`rule-${r.rule.key}`"
      >
        <h3 :id="`rule-${r.rule.key}`">
          {{ titleOf(r) }}
          <span
            v-if="!VERIFIED.has(`${analysis.row.abbreviation}.${r.rule.key}`)"
            class="tag"
            :title="t('rotation.unverifiedTip')"
            >{{
              t("rotation.unverified")
            }}</span
          >
          <small v-if="r.whole"
            >{{
              t("rotation.summary", {
                n: r.windows.length,
                gcds: r.missedGcds,
                actions: r.missedActions,
              })
            }}<template v-if="hasWrong(r)">{{
              t("rotation.wrongSummary", { n: r.wrongGcds })
            }}</template></small
          >
        </h3>
        <ScrollRegion cards :label="titleOf(r)">
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("rotation.window") }}</th>
                <th v-if="r.rule.gcds" scope="col" class="num">GCD</th>
                <th v-if="hasWrong(r)" scope="col" class="num">
                  {{ t("rotation.wrong") }}
                </th>
                <th
                  v-for="(g, i) in r.rule.expect ?? []"
                  :key="i"
                  scope="col"
                  class="num"
                  :title="
                    g.actions.map((id) => skillName(id, '')).join(t('nameSep'))
                  "
                >
                  {{ groupName(g) }}
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="w in r.windows" :key="w.fromMs" class="row">
                <th scope="row">
                  <button
                    type="button"
                    class="time"
                    :aria-label="t('events.jump', { at: elapsed(w.fromMs) })"
                    @click="review(analysis.row.player, w)"
                  >
                    {{ elapsed(w.fromMs) }}
                  </button>
                  <span v-if="w.state !== 'counted'" class="tag">{{
                    t(`rotation.state.${w.state}`)
                  }}</span>
                </th>
                <td
                  :data-label="'GCD'"
                  v-if="w.gcds"
                  class="num gcd"
                  :class="tone(w.gcds, w.state === 'counted')"
                >
                  {{ w.gcds.actual }} / {{ w.gcds.expected }}
                </td>
                <td
                  :data-label="t('rotation.wrong')"
                  v-if="w.wrong !== undefined"
                  class="num"
                  :class="
                    w.state === 'counted' && w.wrong > 0 ? 'hold' : 'muted'
                  "
                >
                  {{ w.wrong }}
                </td>
                <td
                  :data-label="
                    r.rule.expect?.[i] ? groupName(r.rule.expect[i]) : ''
                  "
                  v-for="(g, i) in w.groups"
                  :key="i"
                  class="num"
                  :class="
                    r.rule.expect?.[i]?.limit
                      ? limitTone(g, w.state === 'counted')
                      : tone(g, w.state === 'counted')
                  "
                >
                  {{ g.actual }} / {{ g.expected }}
                </td>
                <td v-if="!missedAny(r, w)" class="allgood">
                  {{ t("check.allUsed") }}
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </template>
  </div>
</template>

<style scoped>
.windows {
  display: grid;
  gap: 16px;
}
.allgood {
  display: none;
}
/* On a phone a window is a small card: its time, GCDs, then only the groups that fell short, a few per line. */
@container data-table (width < 440px) {
  .windows .data tbody tr.row {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(88px, 1fr));
    gap: 4px 8px;
    padding-block-end: 8px;
  }
  .windows .data tbody tr.row > * {
    border: 0;
    padding: 2px 10px;
  }
  .windows .data tbody tr.row > th {
    grid-column: 1 / -1;
    padding-block: 6px;
  }
  .windows .data tbody tr.row > td.good:not(.gcd) {
    display: none;
  }
  .windows .data tbody tr.row > td.allgood {
    display: block;
    grid-column: span 2;
    color: var(--good);
  }
}
.rule {
  display: grid;
  gap: 8px;
  min-width: 0;
}
h3 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  font: 600 14px var(--font);
}
h3 small {
  color: var(--muted);
  font-weight: 400;
}
th .tag,
td .tag {
  margin-inline-start: 8px;
}
td.good,
h3 small.good {
  color: var(--good);
}
td.hold,
h3 small.hold {
  color: var(--hold);
  font-weight: 600;
}
td.muted {
  color: var(--muted);
}
</style>
