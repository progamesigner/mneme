<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { BLM_ERRORS, type BlmCount, type BlmError } from "../rotation/blm";
import { ESTEEM_ACTIONS } from "../rotation/drk";
import { VERIFIED } from "../rotation/jobs";
import { PROCS } from "../rotation/procs";
import type { Count, RuleResult } from "../rotation/windows";
import ContentCard from "../ui/ContentCard.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import { usePull } from "./context";

// The job's buff windows: each window down, its GCD count and expected actions across (actual / expected).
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
      : "warn";
// At-most groups (LimitedActions) warn when used more often than allowed.
const limitTone = (c: Count, counted: boolean) =>
  !counted ? "muted" : c.actual > c.expected ? "warn" : "good";
const hasWrong = (r: RuleResult) =>
  r.windows.some((w) => w.wrong !== undefined);
const combos = computed(() => props.analysis.combos);
const procs = computed(() => props.analysis.procs);
const dots = computed(() => props.analysis.dots);
const pct = (n: number) => `${n.toFixed(1)}%`;
const blm = computed(() => props.analysis.blm);
// xivanalysis lists only cycles with an error above "short" (final or downtime cycles stay hidden).
const flagged = computed(() =>
  (blm.value ?? []).filter((c) => BLM_ERRORS[c.error] > BLM_ERRORS.short),
);
const lastStart = computed(() => blm.value?.at(-1)?.start);
const blmReason = (e: BlmError) =>
  t(`rotation.blm.error.${e}`, {
    f1: skillName(141, ""),
    f3: skillName(152, ""),
    f4: skillName(3577, ""),
    despair: skillName(16505, ""),
    flareStar: skillName(36989, ""),
    manafont: skillName(158, ""),
    paradox: skillName(25797, ""),
    thunder: skillName(36986, ""),
  });
const triplecast = computed(() => props.analysis.triplecast);
const ast = computed(() => props.analysis.ast);
const mnk = computed(() => props.analysis.mnk);
const dances = computed(() => props.analysis.dances);
const esteem = computed(() => props.analysis.esteem);
const DANCE_ISSUES = ["missed", "unclean", "extraMoves", "zeroStep"] as const;
const danceIssues = (d: NonNullable<typeof dances.value>[number]) =>
  DANCE_ISSUES.filter((k) => d[k]);
// Each MNK finding: its message, the count or ratio, and whether it is a problem.
const mnkItems = computed(() => {
  const m = mnk.value;
  if (m === undefined) return [];
  const short = m.balances.reduce(
    (n, b) => n + Math.max(0, b.stacks - b.used),
    0,
  );
  const bads = m.balances.reduce((n, b) => n + b.bads, 0);
  const ratio = (r: { correct: number; total: number }) => ({
    text: `${r.correct} / ${r.total}`,
    bad: r.correct < r.total,
  });
  const n = (v: number) => ({ text: String(v), bad: v > 0 });
  return [
    { key: "formless", ...n(m.formless) },
    { key: "reset", ...n(m.reset) },
    { key: "skipped", ...n(m.skipped) },
    { key: "dropped", ...n(m.dropped) },
    { key: "balanceShort", ...n(short) },
    { key: "balanceBad", ...n(bads) },
    { key: "nadiOvercap", ...n(m.nadiOvercap) },
    { key: "lostPhantomRush", ...n(m.lostPhantomRushes) },
    { key: "formlessUse", ...ratio(m.formlessUse) },
    { key: "balanceAfterOpo", ...ratio(m.balanceAfterOpo) },
    { key: "firesReplyAfterOpo", ...ratio(m.firesReplyAfterOpo) },
    { key: "formlessOverwrites", ...n(m.formlessOverwrites) },
    { key: "revolutions", ...n(m.revolutions) },
  ];
});
const mnkNames = computed(() => ({
  pb: skillName(69, ""),
  shift: skillName(4262, ""),
  reply: skillName(36950, ""),
  revolution: skillName(25765, ""),
  rush: skillName(25769, ""),
}));
const tone3 = { gain: "good", neutral: "muted", loss: "warn" } as const;
const blmCount = (c: BlmCount) =>
  c.expected === undefined ? `${c.actual}` : `${c.actual} / ${c.expected}`;
const blmTone = (c: BlmCount) =>
  c.expected === undefined ? "muted" : c.actual < c.expected ? "warn" : "good";
// The logged status name the player had, else the first action that uses it.
const procName = (statusId: number) =>
  props.analysis.row.effects.find((e) => e.effectId === statusId)?.name ||
  skillName(
    PROCS.get(props.analysis.row.abbreviation)?.find(
      (p) => p.statusId === statusId,
    )?.actions[0] ?? 0,
    "",
  );
const names = (ids: readonly number[]) =>
  ids.map((id) => skillName(id, "")).join(" → ");
const titleOf = (r: RuleResult) =>
  r.rule.actionId === 0
    ? t(`rotation.rule.${r.rule.key}`)
    : skillName(r.rule.actionId, r.rule.key);
</script>

<template>
  <ContentCard :title="t('rotation.title')" heading-id="job-checks">
    <template #tip>
      <InfoTip :label="t('rotation.tip')">{{ t("rotation.basis") }}</InfoTip>
    </template>
    <p
      v-if="checks === 'pvp' || (analysis.pvp && checks === undefined)"
      class="note"
    >
      {{ t("rotation.pvp") }}
    </p>
    <p v-else-if="checks === undefined && !blm && !triplecast" class="note">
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
                    w.state === 'counted' && w.wrong > 0 ? 'warn' : 'muted'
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
    <section v-if="combos" class="rule" aria-labelledby="rule-combos">
      <h3 id="rule-combos">
        {{ t("rotation.combo.title") }}
        <small>{{ t("rotation.combo.summary", { n: combos.length }) }}</small>
      </h3>
      <p v-if="combos.length === 0" class="note">
        {{ t("rotation.combo.clean") }}
      </p>
      <ScrollRegion cards v-else :label="t('rotation.combo.title')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th scope="col">{{ t("rotation.combo.issue") }}</th>
              <th scope="col">{{ t("rotation.combo.action") }}</th>
              <th scope="col">{{ t("rotation.combo.chain") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(c, i) in combos" :key="i">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(c.at) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: Math.max(0, c.at - 10000),
                      toMs: c.at + 2500,
                    })
                  "
                >
                  {{ elapsed(c.at) }}
                </button>
              </th>
              <td :data-label="t('rotation.combo.issue')">
                {{ t(`rotation.combo.type.${c.type}`) }}
              </td>
              <td :data-label="t('rotation.combo.action')">
                {{ skillName(c.actionId, "") }}
              </td>
              <td :data-label="t('rotation.combo.chain')" class="muted">
                {{ c.chain.length ? names(c.chain) : "—" }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="procs" class="rule" aria-labelledby="rule-procs">
      <h3 id="rule-procs">
        {{ t("rotation.proc.title") }}
        <small>{{
          t("rotation.proc.summary", {
            dropped: procs.rows.reduce((n, r) => n + r.dropped, 0),
            overwritten: procs.rows.reduce((n, r) => n + r.overwritten, 0),
          })
        }}</small>
      </h3>
      <p v-if="procs.rows.length === 0" class="note">
        {{ t("rotation.proc.none") }}
      </p>
      <ScrollRegion cards v-else :label="t('rotation.proc.title')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.proc.name") }}</th>
              <th scope="col" class="num">{{ t("rotation.proc.gained") }}</th>
              <th scope="col" class="num">{{ t("rotation.proc.used") }}</th>
              <th scope="col" class="num">
                {{ t("rotation.proc.type.dropped") }}
              </th>
              <th scope="col" class="num">
                {{ t("rotation.proc.type.overwritten") }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in procs.rows" :key="r.statusId">
              <th scope="row">{{ procName(r.statusId) }}</th>
              <td :data-label="t('rotation.proc.gained')" class="num">
                {{ r.gained }}
              </td>
              <td :data-label="t('rotation.proc.used')" class="num">
                {{ r.used }}
              </td>
              <td
                :data-label="t('rotation.proc.type.dropped')"
                class="num"
                :class="r.dropped > 0 ? 'warn' : 'muted'"
              >
                {{ r.dropped }}
              </td>
              <td
                :data-label="t('rotation.proc.type.overwritten')"
                class="num"
                :class="r.overwritten > 0 ? 'warn' : 'muted'"
              >
                {{ r.overwritten }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
      <ScrollRegion
        cards
        v-if="procs.issues.length"
        :label="t('rotation.proc.list')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th scope="col">{{ t("rotation.proc.name") }}</th>
              <th scope="col">{{ t("rotation.combo.issue") }}</th>
              <th scope="col" class="num">{{ t("rotation.proc.lost") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(p, i) in procs.issues" :key="i">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(p.at) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: Math.max(0, p.at - 10000),
                      toMs: p.at + 2500,
                    })
                  "
                >
                  {{ elapsed(p.at) }}
                </button>
              </th>
              <td :data-label="t('rotation.proc.name')">
                {{ procName(p.statusId) }}
              </td>
              <td :data-label="t('rotation.combo.issue')">
                {{ t(`rotation.proc.type.${p.type}`) }}
              </td>
              <td :data-label="t('rotation.proc.lost')" class="num">
                {{ p.lost }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="dots" class="rule" aria-labelledby="rule-dots">
      <h3 id="rule-dots">
        {{ t("rotation.dot.title") }}
        <small :class="dots.percent >= dots.target ? 'good' : 'warn'">{{
          t("rotation.dot.summary", {
            percent: pct(dots.percent),
            target: `${dots.target}%`,
          })
        }}</small>
      </h3>
      <ScrollRegion cards :label="t('rotation.dot.title')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.action") }}</th>
              <th scope="col" class="num">{{ t("rotation.dot.uptime") }}</th>
              <th scope="col" class="num">{{ t("rotation.dot.clip") }}</th>
              <th scope="col" class="num">{{ t("rotation.dot.applied") }}</th>
              <th scope="col" class="num">{{ t("rotation.dot.targets") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in dots.rows" :key="r.statusId">
              <th scope="row">{{ skillName(r.actionId, "") }}</th>
              <td :data-label="t('rotation.dot.uptime')" class="num">
                {{ pct(r.uptime) }}
              </td>
              <td
                :data-label="t('rotation.dot.clip')"
                class="num"
                :class="r.clipPerMinute > 0 ? 'warn' : 'muted'"
              >
                {{ (r.clipPerMinute / 1000).toFixed(1) }}
              </td>
              <td :data-label="t('rotation.dot.applied')" class="num">
                {{ r.applications }}
              </td>
              <td :data-label="t('rotation.dot.targets')" class="num">
                {{ r.targets }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="blm" class="rule" aria-labelledby="rule-blm">
      <h3 id="rule-blm">
        {{ t("rotation.blm.title") }}
        <small :class="flagged.length ? 'warn' : 'good'">{{
          t(
            "rotation.blm.summary",
            {
              flagged: flagged.length,
              total: blm.length,
            },
            blm.length,
          )
        }}</small>
      </h3>
      <p v-if="flagged.length === 0" class="note">
        {{ t("rotation.blm.none") }}
      </p>
      <ScrollRegion cards v-else :label="t('rotation.blm.title')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th scope="col">{{ t("rotation.blm.reason") }}</th>
              <th scope="col" class="num">{{ skillName(3577, "") }}</th>
              <th scope="col" class="num">{{ skillName(16505, "") }}</th>
              <th scope="col" class="num">{{ skillName(36989, "") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="c in flagged" :key="c.start">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(c.start) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: c.start,
                      toMs: c.end,
                    })
                  "
                >
                  {{ elapsed(c.start) }}
                </button>
              </th>
              <td :data-label="t('rotation.blm.reason')">
                {{ blmReason(c.error) }}
                <span v-if="c.start === lastStart" class="tag">{{
                  t("rotation.blm.last")
                }}</span>
              </td>
              <td
                :data-label="skillName(3577, '')"
                class="num"
                :class="blmTone(c.fire4)"
              >
                {{ blmCount(c.fire4) }}
              </td>
              <td
                :data-label="skillName(16505, '')"
                class="num"
                :class="blmTone(c.despair)"
              >
                {{ blmCount(c.despair) }}
              </td>
              <td
                :data-label="skillName(36989, '')"
                class="num"
                :class="blmTone(c.flareStar)"
              >
                {{ blmCount(c.flareStar) }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="triplecast" class="rule" aria-labelledby="rule-triplecast">
      <h3 id="rule-triplecast">
        {{ skillName(7421, "") }}
        <small :class="triplecast.overwritten ? 'warn' : ''">{{
          t(
            "rotation.triplecast.summary",
            {
              n: triplecast.windows.length,
              overwritten: triplecast.overwritten,
            },
            triplecast.windows.length,
          )
        }}</small>
      </h3>
      <ScrollRegion
        cards
        v-if="triplecast.windows.length"
        :label="skillName(7421, '')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th scope="col">{{ t("rotation.triplecast.spells") }}</th>
              <th scope="col">
                {{ t("rotation.triplecast.b3", { b3: skillName(154, "") }) }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="w in triplecast.windows" :key="w.start">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(w.start) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: w.start,
                      toMs: w.end,
                    })
                  "
                >
                  {{ elapsed(w.start) }}
                </button>
              </th>
              <td :data-label="t('rotation.triplecast.spells')">
                {{ names(w.actions) }}
              </td>
              <td
                :data-label="
                  t('rotation.triplecast.b3', { b3: skillName(154, '') })
                "
                :class="w.blizzard3 ? tone3[w.blizzard3] : 'muted'"
              >
                {{
                  w.blizzard3
                    ? t(`rotation.triplecast.verdict.${w.blizzard3}`)
                    : "—"
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="mnk" class="rule" aria-labelledby="rule-mnk">
      <h3 id="rule-mnk">
        {{ t("rotation.mnk.title") }}
        <span class="tag" :title="t('rotation.unverifiedTip')">{{
          t("rotation.unverified")
        }}</span>
        <small :class="mnkItems.some((i) => i.bad) ? 'warn' : ''">{{
          t("rotation.mnk.summary", {
            n: mnkItems.filter((i) => i.bad).length,
          })
        }}</small>
      </h3>
      <ScrollRegion cards :label="t('rotation.mnk.title')">
        <table class="data">
          <tbody>
            <tr v-for="i in mnkItems" :key="i.key">
              <th scope="row">
                {{ t(`rotation.mnk.item.${i.key}`, mnkNames) }}
              </th>
              <td
                :data-label="t('table.value')"
                class="num"
                :class="i.bad ? 'warn' : 'muted'"
              >
                {{ i.text }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
      <ScrollRegion cards v-if="mnk.balances.length" :label="mnkNames.pb">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">
                {{ t("rotation.ast.window", { buff: mnkNames.pb }) }}
              </th>
              <th scope="col" class="num">{{ t("rotation.mnk.used") }}</th>
              <th scope="col" class="num">{{ mnkNames.shift }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="b in mnk.balances" :key="b.at">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(b.at) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: b.at,
                      toMs: b.at + 20000,
                    })
                  "
                >
                  {{ elapsed(b.at) }}
                </button>
              </th>
              <td
                :data-label="t('rotation.mnk.used')"
                class="num"
                :class="b.used < b.stacks ? 'warn' : 'good'"
              >
                {{ b.used }} / {{ b.stacks }}
              </td>
              <td
                :data-label="mnkNames.shift"
                class="num"
                :class="b.bads ? 'warn' : 'muted'"
              >
                {{ b.bads }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="esteem" class="rule" aria-labelledby="rule-esteem">
      <h3 id="rule-esteem">
        {{ t("rotation.esteem.title") }}
        <span class="tag" :title="t('rotation.unverifiedTip')">{{
          t("rotation.unverified")
        }}</span>
        <small :class="esteem.some((w) => !w.full) ? 'warn' : ''">{{
          t("rotation.esteem.summary", {
            flagged: esteem.filter((w) => !w.full).length,
            total: esteem.length,
          })
        }}</small>
      </h3>
      <ScrollRegion
        cards
        v-if="esteem.length"
        :label="t('rotation.esteem.title')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th
                v-for="id in ESTEEM_ACTIONS"
                :key="id"
                scope="col"
                class="num"
              >
                {{ skillName(id, "") }}
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="w in esteem" :key="w.start">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(w.start) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: w.start,
                      toMs: Math.min(w.end, w.start + 25000),
                    })
                  "
                >
                  {{ elapsed(w.start) }}
                </button>
                <span v-if="w === esteem.at(-1)" class="tag">{{
                  t("rotation.blm.last")
                }}</span>
              </th>
              <td
                :data-label="skillName(Number(k), '')"
                v-for="(n, k) in w.uses"
                :key="k"
                class="num"
                :class="w.full ? 'muted' : n === 1 ? 'good' : 'warn'"
              >
                {{ n }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="dances" class="rule" aria-labelledby="rule-dances">
      <h3 id="rule-dances">
        {{ t("rotation.dance.title") }}
        <span class="tag" :title="t('rotation.unverifiedTip')">{{
          t("rotation.unverified")
        }}</span>
        <small
          :class="dances.some((d) => danceIssues(d).length) ? 'warn' : ''"
          >{{
            t("rotation.dance.summary", {
              flagged: dances.filter((d) => danceIssues(d).length).length,
              total: dances.length,
            })
          }}</small
        >
      </h3>
      <ScrollRegion
        cards
        v-if="dances.some((d) => danceIssues(d).length)"
        :label="t('rotation.dance.title')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("rotation.combo.at") }}</th>
              <th scope="col">{{ t("rotation.dance.dance") }}</th>
              <th scope="col">{{ t("rotation.blm.reason") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="d in dances.filter((x) => danceIssues(x).length)"
              :key="d.at"
            >
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(d.at) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: d.at,
                      toMs: d.at + 8000,
                    })
                  "
                >
                  {{ elapsed(d.at) }}
                </button>
              </th>
              <td :data-label="t('rotation.dance.dance')">
                {{ skillName(d.step, "") }} →
                {{ d.finish ? skillName(d.finish, "") : "—" }}
                ({{ t("rotation.dance.moves", { n: d.moves }, d.moves) }})
              </td>
              <td :data-label="t('rotation.blm.reason')" class="warn">
                {{
                  danceIssues(d)
                    .map((k) => t(`rotation.dance.issue.${k}`))
                    .join(t("listSep"))
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
    <section v-if="ast" class="rule" aria-labelledby="rule-ast">
      <h3 id="rule-ast">
        {{ t("rotation.ast.title") }}
        <span class="tag" :title="t('rotation.unverifiedTip')">{{
          t("rotation.unverified")
        }}</span>
        <small
          :class="
            ast.draw.missed ||
            ast.draw.overwritten ||
            ast.draw.cards < ast.draw.maxCards
              ? 'warn'
              : ''
          "
          >{{
            t("rotation.ast.summary", ast.draw)
          }}</small
        >
      </h3>
      <ScrollRegion
        cards
        v-if="ast.divination.length"
        :label="t('rotation.ast.title')"
      >
        <table class="data">
          <thead>
            <tr>
              <th scope="col">
                {{ t("rotation.ast.window", { buff: skillName(16552, "") }) }}
              </th>
              <th scope="col" class="num">{{ t("rotation.ast.cards") }}</th>
              <th scope="col">{{ skillName(3606, "") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="w in ast.divination" :key="w.fromMs">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(w.fromMs) })"
                  @click="
                    review(analysis.row.player, {
                      fromMs: w.fromMs,
                      toMs: w.toMs,
                    })
                  "
                >
                  {{ elapsed(w.fromMs) }}
                </button>
              </th>
              <td
                :data-label="t('rotation.ast.cards')"
                class="num"
                :class="w.cards < 2 ? 'warn' : 'good'"
              >
                {{ w.cards }} / 2
              </td>
              <td
                :data-label="skillName(3606, '')"
                :class="w.lightspeed ? 'good' : 'warn'"
              >
                {{
                  t(w.lightspeed ? "rotation.ast.used" : "rotation.ast.unused")
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  </ContentCard>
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
td.warn,
h3 small.warn {
  color: var(--warn);
  font-weight: 600;
}
td.muted {
  color: var(--muted);
}
</style>
