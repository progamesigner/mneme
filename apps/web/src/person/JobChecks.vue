<script setup lang="ts">
import { computed, ref, shallowRef, toRaw } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { Goal } from "../jobs/finding";
import { messageParams } from "../jobs/view";
import { MIN_LEVEL } from "../level";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import EstimateMark from "../ui/EstimateMark.vue";
import FoldRow from "../ui/FoldRow.vue";
import InfoTip from "../ui/InfoTip.vue";
import SectionTitle from "../ui/SectionTitle.vue";
import { type JobCheck, jobChecks, type Occurrence } from "./checks";
import JobCheckCard from "./JobCheckCard.vue";

// The person page's job checks: a card per kind of problem, then the checks that passed folded into one line.
const props = defineProps<{
  analysis: PersonalAnalysis;
  // The stretch selected on the timeline; a card's time stays pressed while it is the one selected.
  range: [number, number] | undefined;
}>();
const emit = defineEmits<{ clear: [] }>();
const { t, te } = useI18n();
const { elapsed, seconds, skillName, jobName } = useFormat();
const { review } = usePull();

const result = computed(() => jobChecks(props.analysis));
const versionNote = computed(() =>
  t("jobResult.version", {
    job: jobName(props.analysis.row.abbreviation),
    from: props.analysis.checksFrom,
  }),
);
const title = (key: string) => (te(`${key}.title`) ? t(`${key}.title`) : key);
const round1 = (x: number) => Math.round(x * 10) / 10;
const amount = (g: Goal) =>
  g.unit === "percent" ? `${round1(g.actual)}%` : String(round1(g.actual));
const targetOf = (g: Goal) =>
  t(g.higherIsBetter ? "check.target" : "check.targetMax", {
    n: g.unit === "percent" ? `${round1(g.target)}%` : round1(g.target),
  });

// The text of one card; the model holds only numbers and keys.
const view = (c: JobCheck) => {
  if (c.kind === "burst" && c.burst)
    return {
      kind: t("burst.title"),
      tone: "buff" as const,
      value: `${c.burst.hit} / ${c.burst.total}`,
      target: t("check.burstTarget"),
      title: t(
        "check.burstWhat",
        { n: c.burst.total - c.burst.hit },
        c.burst.total - c.burst.hit,
      ),
      next: t("check.burstNext"),
    };
  if (c.kind === "idle") {
    const longest = [...c.occurrences].sort(
      (a, b) => b.toMs - b.fromMs - (a.toMs - a.fromMs),
    )[0];
    return {
      kind: t("idle.title"),
      value: seconds(c.idleMs ?? 0),
      title: longest
        ? t("check.idleWhat", {
            at: elapsed(longest.fromMs),
            s: seconds(longest.toMs - longest.fromMs),
            n: c.occurrences.length,
          })
        : "",
      next: t("idle.next"),
    };
  }
  if (c.kind === "combo")
    return {
      kind: t("rotation.combo.title"),
      value: t("rotation.combo.summary", { n: c.occurrences.length }),
      title: t(
        "check.comboWhat",
        { n: c.occurrences.length },
        c.occurrences.length,
      ),
      next: t("check.comboNext"),
    };
  if (c.kind === "cooldown") {
    const u = c.cooldown;
    const o = c.occurrences[0];
    const name = u
      ? u.actionIds
          .map((id, i) => skillName(id, u.names[i] ?? ""))
          .join(t("nameSep"))
      : "";
    return {
      kind: t("cooldown.title"),
      value: o ? seconds(o.toMs - o.fromMs) : undefined,
      title: t(
        "check.cooldownWhat",
        { name, at: elapsed(o?.fromMs ?? 0), uses: u?.uses ?? 0 },
        u?.uses ?? 0,
      ),
      next: t("check.cooldownNext"),
    };
  }
  const f = c.findings[0];
  const params =
    f && messageParams(f.params, (id) => skillName(id, String(id)));
  return {
    kind: title(c.key),
    value: c.goal ? amount(c.goal) : undefined,
    target: c.goal ? targetOf(c.goal) : undefined,
    title:
      f && params && te(`${c.key}.text`)
        ? t(`${c.key}.text`, params)
        : t("check.goalUnmet"),
    next: f && params && te(`${c.key}.next`) ? t(`${c.key}.next`, params) : "",
  };
};
const cards = computed(() =>
  result.value.todo.map((c, i) => ({ id: `${c.key}-${i}`, c, ...view(c) })),
);
const passed = computed(() =>
  result.value.passed.map((p) => ({
    key: p.goal.key,
    name: title(p.goal.key),
    value: p.observed
      ? t("check.observedValue", { n: round1(p.goal.actual) })
      : `${amount(p.goal)} / ${targetOf(p.goal)}`,
    observed: p.observed,
    estimated: p.goal.confidence === "estimated",
  })),
);
const met = computed(() => passed.value.filter((p) => !p.observed).length);
const observed = computed(() => passed.value.length - met.value);
const open = ref(false);
// The closed row names the first few checks met, ending in "…" when there are more.
const passedNames = computed(() => {
  const names = passed.value.map((p) => p.name);
  return names.slice(0, 3).join(t("listSep")) + (names.length > 3 ? "…" : "");
});

// The card time pressed now; it lets go once the range is changed some other way.
const picked = shallowRef<{ id: string; i: number; range: [number, number] }>();
const pressedOf = (id: string) =>
  picked.value?.id === id &&
  props.range &&
  toRaw(props.range) === picked.value.range
    ? picked.value.i
    : undefined;
const pick = async (id: string, i: number, o: Occurrence) => {
  if (pressedOf(id) === i) {
    picked.value = undefined;
    emit("clear");
    return;
  }
  await review(props.analysis.row.player, o);
  if (props.range) picked.value = { id, i, range: toRaw(props.range) };
};
const level = computed(() => props.analysis.row.level ?? 100);
</script>

<template>
  <section class="checks" aria-labelledby="job-checks">
    <SectionTitle id="job-checks" :title="t('check.title')">
      <template #tip>
        <InfoTip :label="t('jobResult.tip')">{{
          t("jobResult.basis")
        }}</InfoTip>
      </template>
      <template v-if="cards.length || passed.length" #note>
        <span class="count">
          <b v-if="cards.length">{{
            t("check.todoCount", { n: cards.length }, cards.length)
          }}</b><template v-if="cards.length && met">{{ t("dotSep") }}</template
          ><template v-if="met">{{
            t("check.metCount", { n: met }, met)
          }}</template>
        </span>
      </template>
    </SectionTitle>
    <p v-if="!analysis.job" class="note">
      {{
        analysis.pvp
          ? t("jobResult.pvp")
          : level < MIN_LEVEL
            ? t("jobResult.synced", { level, min: MIN_LEVEL })
            : analysis.partial === "version"
              ? versionNote
              : t("jobResult.noRules", {
                  job: jobName(analysis.row.abbreviation),
                })
      }}
    </p>
    <p v-else-if="analysis.partial" class="note">
      {{
        analysis.partial === "synced"
          ? t("jobResult.partial", { level })
          : versionNote
      }}
    </p>
    <p v-if="cards.length === 0" class="note">{{ t("jobResult.none") }}</p>
    <div v-else class="cards" :style="{ '--n': Math.min(3, cards.length) }">
      <JobCheckCard
        v-for="x in cards"
        :key="x.id"
        :kind="x.kind"
        :tone="x.tone"
        :title="x.title"
        :value="x.value"
        :target="x.target"
        :next="x.next"
        :estimated="x.c.estimated"
        :unverified="x.c.unverified"
        :missing="x.c.missing"
        :occurrences="x.c.occurrences"
        :pressed="pressedOf(x.id)"
        @pick="(i) => pick(x.id, i, x.c.occurrences[i] as Occurrence)"
      />
    </div>
    <div v-if="passed.length" class="fold-box">
      <FoldRow
        class="fold"
        :open="open"
        controls="job-checks-passed"
        @toggle="open = !open"
      >
        <span class="ok" aria-hidden="true">✓</span>
        <span
          >{{ met ? t("check.passed", { n: met }, met) : ""
          }}<template v-if="met && observed">{{ t("partSep") }}</template></span
        ><span class="more"
          ><template v-if="observed">{{
            t("check.observed", { n: observed }, observed)
          }}</template><span class="names">{{ passedNames }}</span></span
        >
      </FoldRow>
      <ul v-show="open" id="job-checks-passed" class="passed">
        <li v-for="p in passed" :key="p.key">
          <span class="name">{{ p.name }}</span>
          <span class="value"
            ><EstimateMark v-if="p.estimated">{{ p.value }}</EstimateMark
            ><template v-else>{{ p.value }}</template></span
          >
          <span class="badge" :class="{ observed: p.observed }">{{
            p.observed ? t("check.badgeObserved") : t("jobResult.met")
          }}</span>
        </li>
      </ul>
    </div>
  </section>
</template>

<style scoped>
.checks {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 12px;
}
.count {
  min-width: 0;
  color: var(--muted);
  font-size: var(--fs-label);
  text-wrap: balance;
}
.count b {
  color: var(--hold);
  font-weight: 600;
}
/* Up to three equal columns filling the row, as the board. */
.cards {
  display: grid;
  grid-template-columns: repeat(var(--n), minmax(0, 1fr));
  gap: 12px;
}
@media (width < 720px) {
  .cards {
    grid-template-columns: minmax(0, 1fr);
  }
}
/* The checks met: one full-width row naming the first few, opening into the list. */
.fold-box {
  border: var(--bw) solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  overflow: hidden;
}
.fold {
  color: var(--good);
}
.more {
  min-width: 0;
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.names {
  margin-inline-start: 1em;
}
.ok {
  color: var(--good);
  font-weight: 700;
}
.passed {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
}
.passed li {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  min-height: var(--hit);
  padding: 8px 16px;
  border-top: 1px solid var(--hair);
  font-size: 14px;
}
.name {
  flex: 1 1 160px;
}
.value {
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.badge {
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--good) 50%, var(--panel));
  border-radius: 999px;
  color: var(--good);
  font-size: var(--fs-label);
}
.badge.observed {
  border-color: var(--line);
  color: var(--muted);
}
.note {
  margin: 0;
  color: var(--muted);
}
</style>
