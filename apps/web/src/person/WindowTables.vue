<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { VERIFIED } from "../rotation/jobs";
import type { Count, RuleResult } from "../rotation/windows";
import ScrollRegion from "../ui/ScrollRegion.vue";

// The job's own buff windows: each window down, its GCD count and expected actions across (actual / expected).
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, skillName, jobName } = useFormat();
const { review } = usePull();
const checks = computed(() => props.analysis.jobWindows);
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
const titleOf = (r: RuleResult) =>
  r.rule.actionId === 0
    ? t(`rotation.rule.${r.rule.key}`)
    : skillName(r.rule.actionId, r.rule.key);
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
          <small v-if="r.windows.length"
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
        <p v-if="r.windows.length === 0" class="note">
          {{ t("rotation.noWindow", { name: titleOf(r) }) }}
        </p>
        <ScrollRegion cards v-else :label="titleOf(r)">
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
              <tr v-for="w in r.windows" :key="w.fromMs">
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
                  class="num"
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
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </template>
  </div>
</template>

<style scoped>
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
