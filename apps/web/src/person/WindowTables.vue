<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { VERIFIED } from "../rotation/jobs";
import type { Count, RuleResult } from "../rotation/windows";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import TimeButton from "../ui/TimeButton.vue";

// Job buff windows per rule: one line when every counted window was full, else a full table.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { skillName, jobName } = useFormat();
const { review } = usePull();
const checks = computed(() => {
  const all = props.analysis.jobWindows;
  if (!Array.isArray(all)) return all;
  return all.flatMap((r) => {
    if (r.windows.length === 0) return [];
    const counted = r.windows.filter((w) => w.state === "counted");
    const short = counted.filter((w) => missedAny(r, w)).length;
    // Wrong GCDs are not a shortfall, but a rule with any keeps its table so they show.
    const full = counted.length > 0 && short === 0 && !hasWrong(r);
    return [{ ...r, counted: counted.length, short, full }];
  });
});
// A group is named by its first action and its number of kinds; the (i) lists every action.
const groupNames = (g: { actions: readonly number[] }) =>
  g.actions.map((id) => skillName(id, ""));
const groupName = (g: { actions: readonly number[] }) => {
  const names = groupNames(g);
  return names.length === 1
    ? (names[0] ?? "")
    : t("rotation.anyOf", { name: names[0] ?? "", n: names.length });
};
// Gray when full, orange and bold when short, so a column short every time stands out.
const tone = (c: Count, counted: boolean) =>
  counted && c.actual < c.expected ? "hold" : "muted";
// At-most groups (LimitedActions) warn when used more often than allowed.
const limitTone = (c: Count, counted: boolean) =>
  counted && c.actual > c.expected ? "hold" : "muted";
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
    <p v-else-if="checks === 'version'" class="note">
      {{
        t("jobResult.version", {
          job: jobName(analysis.row.abbreviation),
          from: analysis.checksFrom,
        })
      }}
    </p>
    <template v-else>
      <p v-if="absent.length" class="note">
        {{ t("rotation.absent", { names: absent.join(t("listSep")) }) }}
      </p>
      <template v-for="r in checks" :key="r.rule.key">
        <p v-if="r.full" class="full">
          <span class="good">✓</span>
          {{ t("rotation.allFull", { name: titleOf(r), n: r.counted }) }}
          <span
            v-if="!VERIFIED.has(`${analysis.row.abbreviation}.${r.rule.key}`)"
            class="tag"
            :title="t('rotation.unverifiedTip')"
            >{{
              t("rotation.unverified")
            }}</span
          >
        </p>
        <section v-else class="rule" :aria-labelledby="`rule-${r.rule.key}`">
          <h4 :id="`rule-${r.rule.key}`">
            {{
              t("rotation.someShort", {
                name: titleOf(r),
                n: r.counted,
                m: r.short,
              })
            }}
            <span
              v-if="!VERIFIED.has(`${analysis.row.abbreviation}.${r.rule.key}`)"
              class="tag"
              :title="t('rotation.unverifiedTip')"
              >{{
                t("rotation.unverified")
              }}</span
            >
            <small v-if="hasWrong(r)">{{
              t("rotation.wrongSummary", { n: r.wrongGcds })
            }}</small>
          </h4>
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
                    :title="groupNames(g).join(t('listSep'))"
                  >
                    {{ groupName(g)
                    }}<InfoTip
                      v-if="g.actions.length > 1"
                      class="group-tip"
                      :label="t('rotation.groupTip', { name: groupName(g) })"
                      >{{
                        groupNames(g).join(t("listSep"))
                      }}</InfoTip
                    >
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="w in r.windows" :key="w.fromMs" class="row">
                  <th scope="row">
                    <TimeButton
                      :from-ms="w.fromMs"
                      precise
                      @pick="review(analysis.row.player, w)"
                    />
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
  .windows .data tbody tr.row > td.muted:not(.gcd) {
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
h4 {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  margin: 0;
  font: 600 14px var(--font);
}
h4 small {
  color: var(--muted);
  font-weight: 400;
}
.full {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 8px;
  margin: 0;
}
.good {
  color: var(--good);
}
.group-tip {
  margin-inline-start: 4px;
}
th .tag,
td .tag {
  margin-inline-start: 8px;
}
td.hold {
  color: var(--hold);
  font-weight: 700;
}
td.muted {
  color: var(--muted);
}
</style>
