<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BurstCell } from "../burst";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import type { RuleResult, WindowResult } from "../rotation/windows";
import InfoTip from "../ui/InfoTip.vue";
import TimeButton from "../ui/TimeButton.vue";
import WindowTables from "./WindowTables.vue";

// The burst tab: one row per party buff window on a shared time scale, the span of each burst status in it, the
// job buff window it overlaps (its GCDs and what fell short) and the result; then potions that missed every window
// and the job buff windows that overlap no party buff window.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName } = useFormat();
const { review } = usePull();
// The chart runs from 5 s before each party buff window to 30 s after it starts, the same for every window.
const BEFORE_MS = 5000;
const AFTER_MS = 30000;
const SPAN_MS = BEFORE_MS + AFTER_MS;
const AXIS = [-5, 0, 10, 20, 30];
const TONES = ["var(--self)", "var(--hold)", "var(--gold)", "var(--guard)"];
const table = computed(() => props.analysis.burstRows);
const potionsMissed = computed(
  () => props.analysis.burst?.potions.filter((p) => p.coveredMs === 0) ?? [],
);
const statusName = (s: { actionId: number; name: string }) =>
  s.actionId ? skillName(s.actionId, s.name) : s.name;
const text = (c: BurstCell) => {
  if (c.kind === "hit") return { tone: "good", text: t("check.onTime") };
  if (c.kind === "late")
    return { tone: "bad", text: t("burst.late", { s: seconds(c.lateMs) }) };
  if (c.kind === "miss")
    return {
      tone: "bad",
      text:
        c.atMs === undefined
          ? t("burst.unused")
          : t("burst.usedAt", { at: elapsed(c.atMs) }),
    };
  if (c.kind === "cooling") return { tone: "muted", text: t("burst.cooling") };
  return { tone: "muted", text: "—" };
};
const pct = (ms: number) => `${(ms / SPAN_MS) * 100}%`;
const axis = AXIS.map((s, i) => ({
  left: pct(s * 1000 + BEFORE_MS),
  text: s > 0 ? `+${s}` : s < 0 ? `−${-s}` : "0",
  end: i === AXIS.length - 1,
}));
const statuses = computed(() =>
  (table.value?.statuses ?? []).map((s, i) => ({
    name: statusName(s),
    tone: TONES[i % TONES.length] as string,
    // The status's own spans; a status never on the player (cast on the enemy) shows its casts instead.
    spans: props.analysis.row.effects.find((e) => e.effectId === s.effectId)
      ?.spans,
    casts:
      props.analysis.row.skills.find((k) => k.actionId === s.actionId)?.times ??
      [],
  })),
);
const rules = computed(() =>
  Array.isArray(props.analysis.jobWindows) ? props.analysis.jobWindows : [],
);
const ruleName = (r: RuleResult) =>
  r.rule.actionId === 0
    ? t(`rotation.rule.${r.rule.key}`)
    : skillName(r.rule.actionId, r.rule.key);
const groupName = (g: { actions: readonly number[]; per: number }) => {
  const names = g.actions.map((id) => skillName(id, ""));
  return names.length === 1
    ? (names[0] ?? "")
    : t("rotation.anyOf", { name: names[0] ?? "", n: g.per });
};
// A job buff window goes with the party buff window it overlaps; the rest are listed below on their own.
const matchesOf = (fromMs: number, toMs: number) =>
  rules.value.flatMap((r) =>
    r.windows
      .filter((w) => w.fromMs < toMs && w.toMs > fromMs)
      .map((w) => ({ r, w })),
  );
// One square per GCD expected (or cast, if more): filled when cast, hollow red when short.
const cellsOf = (c: { actual: number; expected: number } | undefined) =>
  c
    ? Array.from(
        { length: Math.max(c.expected, c.actual) },
        (_, k) => k < c.actual,
      )
    : [];
const rowsAll = computed(() =>
  (table.value?.rows ?? []).map((r) => {
    const from = r.fromMs - BEFORE_MS;
    const to = r.fromMs + AFTER_MS;
    const clip = (a: number, b: number) => {
      const x = Math.max(a, from);
      const y = Math.min(b, to);
      return y > x ? { left: pct(x - from), width: pct(y - x) } : undefined;
    };
    // Missed and late statuses are named: one by name, several by count, so on-time ones are not hidden.
    const off = r.cells.flatMap((c, i) =>
      c.kind === "miss" || c.kind === "late"
        ? [{ c, name: statuses.value[i]?.name ?? "" }]
        : [],
    );
    const [first] = off;
    const result = first
      ? {
          tone: "bad",
          text:
            off.length === 1
              ? t("burst.oneOff", {
                  name: first.name,
                  result: text(first.c).text,
                })
              : off.every((o) => o.c.kind === "miss" && o.c.atMs === undefined)
                ? t("burst.manyUnused", { n: off.length })
                : t("burst.manyOff", { n: off.length }),
        }
      : r.cells.some((c) => c.kind === "hit")
        ? text({ kind: "hit", atMs: 0 })
        : { tone: "muted", text: "—" };
    return {
      r,
      band: clip(r.fromMs, r.toMs),
      lanes: statuses.value.map((s, i) => {
        const cell = r.cells[i];
        const tone = cell?.kind === "late" ? "var(--bad)" : s.tone;
        const bars = s.spans
          ? s.spans.flatMap(([a, b]) => clip(a, b) ?? [])
          : s.casts.flatMap((at) => clip(at, at + 500) ?? []);
        return { name: s.name, tone, bars, text: cell ? text(cell).text : "" };
      }),
      jobs: matchesOf(r.fromMs, r.toMs).map(({ r: rule, w }) => {
        const short = w.groups.flatMap((g, i) => {
          const e = rule.rule.expect?.[i];
          if (!e || (e.limit ? g.actual <= g.expected : g.actual >= g.expected))
            return [];
          return [`${groupName(e)} ${g.actual} / ${g.expected}`];
        });
        if (w.gcds && w.gcds.actual < w.gcds.expected)
          short.unshift(
            t("burst.gcdShort", { n: w.gcds.expected - w.gcds.actual }),
          );
        return {
          key: `${rule.rule.key}-${w.fromMs}`,
          name: ruleName(rule),
          gcds: w.gcds,
          cells: cellsOf(w.gcds),
          state: w.state,
          short,
        };
      }),
      result,
      potion: r.potion.kind === "hit",
    };
  }),
);
// Job buff windows with nothing short fold into one line; only those that fell short show their GCDs.
const rows = computed(() =>
  rowsAll.value.map((x) => {
    const done = (j: (typeof x.jobs)[number]) =>
      j.state === "counted" && j.short.length === 0;
    return {
      ...x,
      full: x.jobs.filter(done).map((j) => j.name),
      open: x.jobs.filter((j) => !done(j)),
    };
  }),
);
const matched = computed(
  () => new Set(rows.value.flatMap((x) => x.jobs.map((j) => j.key))),
);
// The job column is named after the job buff when every matched window is the same one; else each window is.
const jobNames = computed(
  () => new Set(rows.value.flatMap((x) => x.jobs.map((j) => j.name))),
);
const oneJob = computed(() => jobNames.value.size === 1);
const jobHead = computed(() => {
  const [only] = jobNames.value;
  return oneJob.value && only
    ? t("burst.during", { name: only })
    : t("check.jobWindows");
});
const leftover = computed(() =>
  rules.value.some(
    (r) => r.windows.length === 0 || r.windows.some((w) => !isMatched(r, w)),
  ),
);
const isMatched = (r: RuleResult, w: WindowResult) =>
  matched.value.has(`${r.rule.key}-${w.fromMs}`);
</script>

<template>
  <div class="burst">
    <p class="tip">
      <InfoTip :label="t('person.burstTip')">{{ t("burst.basis") }}</InfoTip>
      {{ t("person.burstTip") }}
    </p>
    <p v-if="!table" class="note">
      {{
        analysis.pvp
          ? t("burst.pvp")
          : t("burst.synced", { level: analysis.row.level ?? 0 })
      }}
    </p>
    <p v-else-if="table.rows.length === 0" class="note">
      {{ t("burst.none") }}
    </p>
    <template v-else>
      <div class="grid head" aria-hidden="true">
        <span>{{ t("burst.windowStart") }}</span>
        <span class="scale">
          <span class="key">
            <span v-for="s in statuses" :key="s.name"
              ><i :style="{ background: s.tone }"></i>{{ s.name }}</span
            >
          </span>
          <span
            v-for="x in axis"
            :key="x.text"
            class="mark"
            :class="{ end: x.end }"
            :style="{ left: x.left }"
            >{{
              x.text
            }}</span
          >
        </span>
        <span class="job-col">{{ jobHead }}</span>
        <span class="end-col">{{ t("burst.alignment") }}</span>
      </div>
      <ol class="rows">
        <li v-for="x in rows" :key="x.r.fromMs" class="grid window">
          <TimeButton
            :from-ms="x.r.fromMs"
            @pick="review(analysis.row.player, x.r)"
          />
          <span
            class="plot"
            :style="{ height: `${10 + 10 * x.lanes.length}px` }"
            role="img"
            :aria-label="
              x.lanes.map((l) => `${l.name} ${l.text}`).join(t('listSep'))
            "
          >
            <i v-if="x.band" class="band" :style="x.band"></i>
            <template v-for="(l, i) in x.lanes" :key="i">
              <i
                v-for="(b, k) in l.bars"
                :key="k"
                class="bar"
                :style="{ ...b, top: `${6 + 10 * i}px`, background: l.tone }"
              ></i>
            </template>
          </span>
          <span class="job-col jobs">
            <span v-if="x.full.length" class="good full"
              >✓
              {{
                oneJob
                  ? t("burst.allUsed")
                  : t("burst.allUsedOf", { names: x.full.join(t("listSep")) })
              }}</span
            >
            <span v-for="j in x.open" :key="j.key" class="job">
              <span v-if="!oneJob" class="job-name">{{ j.name }}</span>
              <span v-if="j.gcds" class="gcds">
                <span class="cells" aria-hidden="true"
                  ><i
                    v-for="(on, k) in j.cells"
                    :key="k"
                    :class="{ on }"
                  ></i></span
                >GCD {{ j.gcds.actual }} / {{ j.gcds.expected }}
              </span>
              <span v-if="j.state !== 'counted'" class="muted">{{
                t(`rotation.state.${j.state}`)
              }}</span>
              <span v-else class="hold">{{ j.short.join(t("listSep")) }}</span>
            </span>
            <span v-if="x.potion" class="muted potion"
              >{{ t("burst.potionColumn") }}・{{ t("check.onTime") }}</span
            >
          </span>
          <b
            class="end-col result"
            :class="x.result.tone"
            :title="x.lanes.map((l) => `${l.name} ${l.text}`).join('\n')"
            >{{ x.result.text
            }}<span class="visually-hidden"
              >（{{
                x.lanes.map((l) => `${l.name} ${l.text}`).join(t("listSep"))
              }}）</span
            ></b
          >
        </li>
      </ol>
      <p v-for="p in potionsMissed" :key="p.fromMs" class="note">
        {{
          p.nearest === undefined
            ? t("burst.potionAlone", { name: p.name, at: elapsed(p.fromMs) })
            : t("burst.potionMiss", {
                name: p.name,
                at: elapsed(p.fromMs),
                buff: p.nearest.name,
                buffAt: elapsed(Math.max(0, p.fromMs + p.nearest.offsetMs)),
              })
        }}
      </p>
      <p v-if="analysis.burst?.skipped" class="note">
        {{
          t(
            "burst.skipped",
            { n: analysis.burst.skipped },
            analysis.burst.skipped,
          )
        }}
      </p>
    </template>
    <h3 v-if="leftover" class="sub">{{ t("burst.otherWindows") }}</h3>
    <WindowTables :analysis="analysis" :matched="isMatched" />
  </div>
</template>

<style scoped>
.burst {
  display: grid;
  gap: 12px;
}
.tip {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-label);
}
/* As the board: the start, the shared scale, the job buff window, the result. */
.grid {
  display: grid;
  grid-template-columns: 120px minmax(0, 1fr) 220px 120px;
  column-gap: 16px;
  align-items: center;
}
.head {
  align-items: end;
  padding-bottom: 6px;
  color: var(--muted);
  font-size: 12px;
}
.scale {
  position: relative;
  height: 34px;
}
.key {
  position: absolute;
  inset-inline-start: 0;
  top: 0;
  display: flex;
  gap: 14px;
  white-space: nowrap;
}
.key span {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.key i {
  width: 12px;
  height: 6px;
  border-radius: 2px;
}
.mark {
  position: absolute;
  bottom: 0;
  translate: -50% 0;
}
.mark.end {
  translate: -100% 0;
}
.end-col {
  text-align: end;
}
.rows {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.window {
  padding: 8px 0;
  border-top: 1px solid var(--hair);
}
.window > :first-child {
  justify-self: start;
}
.plot {
  position: relative;
  display: block;
  min-height: 40px;
  border-radius: 4px;
  background: var(--raise);
}
.band {
  position: absolute;
  inset-block: 0;
  border-inline-start: 1px solid
    color-mix(in srgb, var(--buff) 50%, transparent);
  background: color-mix(in srgb, var(--buff) 14%, transparent);
}
.bar {
  position: absolute;
  height: 8px;
  border-radius: 2px;
}
.jobs {
  display: grid;
  gap: 4px;
  min-width: 0;
  font-size: 12px;
}
.job {
  display: grid;
  gap: 4px;
}
.full {
  overflow-wrap: anywhere;
}
.job-name {
  color: var(--text);
  font-weight: 600;
}
.gcds {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
}
.cells {
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
}
.cells i {
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  border: 1px solid var(--bad);
  border-radius: 2px;
  background: var(--panel);
}
.cells i.on {
  border-color: var(--accent);
  background: var(--accent);
}
.good {
  color: var(--good);
}
.hold {
  color: var(--hold);
}
.bad {
  color: var(--bad);
}
.muted {
  color: var(--muted);
}
.result {
  font-size: 14px;
  overflow-wrap: anywhere;
}
.sub {
  margin: 12px 0 0;
  font-size: 15px;
}
.note {
  margin: 0;
  color: var(--muted);
}
/* A phone: the time, the scale and the result on one line; the job buff window goes under the scale. */
@media (width < 720px) {
  .grid {
    grid-template-columns: auto minmax(0, 1fr) auto;
    column-gap: 10px;
  }
  .head {
    grid-template-columns: minmax(0, 1fr);
  }
  .head > :not(.scale),
  .mark {
    display: none;
  }
  .window .job-col {
    grid-column: 2 / -1;
    grid-row: 2;
    padding-top: 4px;
  }
  .window .jobs:empty {
    display: none;
  }
  /* As the phone board: no GCD squares, and a line only for what fell short. */
  .window .gcds,
  .window .full,
  .window .potion {
    display: none;
  }
  .head .scale {
    height: auto;
  }
  .key {
    position: static;
    flex-wrap: wrap;
    gap: 2px 14px;
  }
}
</style>
