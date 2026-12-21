<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { Finding, Goal } from "../jobs/finding";
import { goalState, messageParams } from "../jobs/view";
import type { PersonalAnalysis } from "../personal";
import ContentCard from "../ui/ContentCard.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import { usePull } from "./context";

// The member's job goals and findings (jobs/): what to fix first, with a jump to it, then every checked goal.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t, te } = useI18n();
const { elapsed, skillName, jobName } = useFormat();
const { review } = usePull();
const SEVERITY_TONE = {
  major: "bad",
  medium: "hold",
  minor: "accent",
} as const;
// A point finding opens 5 s either side on the timeline.
const PAD_MS = 5000;

const result = computed(() => props.analysis.job);
const verified = computed(() => new Set(props.analysis.jobVerified));
const title = (key: string) => (te(`${key}.title`) ? t(`${key}.title`) : key);
const params = (f: Finding) =>
  messageParams(f.params, (id) => skillName(id, String(id)));
const findings = computed(() =>
  (result.value?.findings ?? []).map((f, i) => ({
    id: `${f.key}-${i}`,
    f,
    tone: SEVERITY_TONE[f.severity],
    title: title(f.key),
    text:
      f.confidence === "missing" || !te(`${f.key}.text`)
        ? ""
        : t(`${f.key}.text`, params(f)),
    next:
      f.confidence === "missing" || !te(`${f.key}.next`)
        ? ""
        : t(`${f.key}.next`, params(f)),
    span:
      f.toMs > f.fromMs
        ? { fromMs: f.fromMs, toMs: f.toMs }
        : { fromMs: f.fromMs - PAD_MS, toMs: f.fromMs + PAD_MS },
  })),
);
const value = (g: Goal) => {
  const n = (x: number) => Math.round(x * 10) / 10;
  if (goalState(g) === "observed")
    return t("jobResult.observed", { actual: n(g.actual) });
  return g.unit === "percent"
    ? t("jobResult.percent", { actual: n(g.actual), target: n(g.target) })
    : t("jobResult.count", { actual: n(g.actual), target: n(g.target) });
};
const goals = computed(() =>
  (result.value?.goals ?? []).map((g, i) => ({
    id: `${g.key}-${i}`,
    g,
    title: title(g.key),
    value: value(g),
    state: goalState(g),
  })),
);
const level = computed(() => props.analysis.row.level ?? 100);
</script>

<template>
  <ContentCard :title="t('jobResult.title')" heading-id="job-result-title">
    <template #tip>
      <InfoTip :label="t('jobResult.tip')">{{ t("jobResult.basis") }}</InfoTip>
    </template>
    <p v-if="!result" class="note">
      {{
        analysis.pvp
          ? t("jobResult.pvp")
          : level < 100
            ? t("jobResult.synced", { level })
            : t("jobResult.noRules", {
                job: jobName(analysis.row.abbreviation),
              })
      }}
    </p>
    <template v-else>
      <h3 class="sub">{{ t("jobResult.findings") }}</h3>
      <p v-if="findings.length === 0" class="note">{{ t("jobResult.none") }}</p>
      <ol v-else class="findings">
        <li v-for="x in findings" :key="x.id" class="finding">
          <p class="head">
            <span class="tag" :class="x.tone">{{
              t(`jobResult.severity.${x.f.severity}`)
            }}</span>
            <span v-if="x.f.confidence === 'estimated'" class="tag">{{
              t("jobResult.estimated")
            }}</span>
            <span v-if="!verified.has(x.f.key)" class="tag">
              {{ t("rotation.unverified") }}
              <InfoTip :label="t('rotation.unverified')">{{
                t("rotation.unverifiedTip")
              }}</InfoTip>
            </span>
            <strong>{{ x.title }}</strong>
          </p>
          <p v-if="x.f.confidence === 'missing'" class="muted">
            {{ t("jobResult.missing") }}
          </p>
          <template v-else>
            <p v-if="x.text">{{ x.text }}</p>
            <p v-if="x.next" class="next">
              {{ t("jobResult.next", { text: x.next }) }}
            </p>
          </template>
          <button
            type="button"
            class="link"
            @click="review(analysis.row.player, x.span)"
          >
            {{
              t("jobResult.review", {
                from: elapsed(Math.max(0, x.span.fromMs)),
                to: elapsed(x.span.toMs),
              })
            }}
          </button>
        </li>
      </ol>
      <h3 class="sub">{{ t("jobResult.goals") }}</h3>
      <ScrollRegion cards :label="t('jobResult.goals')">
        <table class="data">
          <tbody>
            <tr v-for="x in goals" :key="x.id">
              <th scope="row">{{ x.title }}</th>
              <td :data-label="t('table.value')" class="num">{{ x.value }}</td>
              <td :data-label="t('table.result')">
                <span
                  v-if="x.state !== 'observed'"
                  class="tag"
                  :class="x.state === 'met' ? 'good' : 'hold'"
                  >{{
                    t(`jobResult.${x.state}`)
                  }}</span
                >
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </template>
  </ContentCard>
</template>

<style scoped>
.sub {
  margin: 0;
  font-size: 14px;
}
.findings {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.finding {
  display: grid;
  gap: 4px;
  padding: 10px 12px;
  border: 1px solid var(--line);
  border-radius: var(--r);
}
.finding p {
  margin: 0;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.next {
  color: var(--muted);
}
.finding .link {
  justify-self: start;
}
</style>
