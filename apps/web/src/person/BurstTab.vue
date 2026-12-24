<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BurstCell } from "../burst";
import { useFormat } from "../format";
import { MIN_LEVEL } from "../level";
import { ownPart } from "../own";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { eventSpan } from "../pull/event-span";
import SectionHead from "../ui/SectionHead.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePartTips } from "./part-tips";
import WindowTables from "./WindowTables.vue";

// Timing: did each burst status start in each party buff window. Fullness lives in WindowTables.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const tips = usePartTips();
const { elapsed, seconds, skillName } = useFormat();
const { review, window } = usePull();
// The chart runs from 5 s before each party buff window to 30 s after it starts, the same for every window.
const BEFORE_MS = 5000;
const AFTER_MS = 30000;
const SPAN_MS = BEFORE_MS + AFTER_MS;
const AXIS = [-5, 0, 10, 20, 30];
// One lane per status, as tall as one result line beside it.
const LANE_PX = 22;
const TONES = ["var(--self)", "var(--gold)", "var(--guard)", "var(--accent)"];
const table = computed(() => props.analysis.burstRows);
const potionSpan = (at: number) =>
  eventSpan(
    { kind: "use", offsetMs: at },
    window.value.durationMs ?? Number.POSITIVE_INFINITY,
  );
const potionsMissed = computed(
  () => props.analysis.burst?.potions.filter((p) => p.coveredMs === 0) ?? [],
);
const statusName = (s: { actionId: number; name: string }) =>
  s.actionId ? skillName(s.actionId, s.name) : s.name;
// Late still counts as met, as in the header: only a window with no use at all is missed.
const result = (c: BurstCell | undefined) => {
  if (c?.kind === "hit") return { tone: "good", text: t("check.onTime") };
  if (c?.kind === "late")
    return { tone: "hold", text: t("burst.late", { s: seconds(c.lateMs) }) };
  if (c?.kind === "miss")
    return {
      tone: "bad",
      text:
        c.atMs === undefined
          ? t("burst.unused")
          : t("burst.missedAt", { at: elapsed(c.atMs) }),
    };
  if (c?.kind === "cooling") return { tone: "muted", text: t("burst.cooling") };
  return { tone: "muted", text: "—" };
};
const pct = (ms: number) => `${(ms / SPAN_MS) * 100}%`;
const axis = AXIS.map((s, i) => ({
  left: pct(s * 1000 + BEFORE_MS),
  text: s > 0 ? `+${s}` : s < 0 ? `−${-s}` : "0",
  end: i === AXIS.length - 1,
}));
const spansOwn = (id: number) => {
  const effect = props.analysis.row.effects.find((e) => e.effectId === id);
  return effect && ownPart(effect);
};
const statuses = computed(() =>
  (table.value?.statuses ?? []).map((s, i) => ({
    name: statusName(s),
    tone: TONES[i % TONES.length] as string,
    // When the player had it from themselves; a status never on them (cast on the enemy) shows its casts instead.
    spans: spansOwn(s.effectId),
    casts:
      props.analysis.row.skills.find((k) => k.actionId === s.actionId)?.times ??
      [],
  })),
);
// Per status, windows met of those counted: they add up to the header's and the badge's numbers.
const summary = computed(() =>
  (props.analysis.burst?.statuses ?? []).map((s) =>
    t("burst.metOf", {
      name: statusName(s),
      hit: s.windows - s.missed.length,
      total: s.windows,
    }),
  ),
);
const rows = computed(() =>
  (table.value?.rows ?? []).map((r) => {
    const from = r.fromMs - BEFORE_MS;
    const to = r.fromMs + AFTER_MS;
    const clip = (a: number, b: number) => {
      const x = Math.max(a, from);
      const y = Math.min(b, to);
      return y > x ? { left: pct(x - from), width: pct(y - x) } : undefined;
    };
    return {
      r,
      band: clip(r.fromMs, r.toMs),
      lanes: statuses.value.map((s, i) => ({
        name: s.name,
        tone: s.tone,
        bars: s.spans
          ? s.spans.flatMap(([a, b]) => clip(a, b) ?? [])
          : s.casts.flatMap((at) => clip(at, at + 500) ?? []),
        result: result(r.cells[i]),
      })),
    };
  }),
);
</script>

<template>
  <div class="burst down gap-24">
    <section class="part down gap-12 shrinks" aria-labelledby="burst-timing">
      <div class="title-line">
        <h3 id="burst-timing" class="sub across">{{ t("burst.timing") }}</h3>
        <p v-if="table?.rows.length" class="summary strong">
          {{ summary.join(t("burst.metSep")) }}
        </p>
      </div>
      <p v-if="!table" class="note">
        {{
          analysis.pvp
            ? t("burst.pvp")
            : t("burst.synced", {
                level: analysis.row.level ?? 0,
                min: MIN_LEVEL,
              })
        }}
      </p>
      <p v-else-if="table.rows.length === 0" class="note">
        {{ t("burst.none") }}
      </p>
      <template v-else>
        <div class="chart">
          <div class="head label" aria-hidden="true">
            <span class="scale">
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
          </div>
          <ol class="rows">
            <li v-for="x in rows" :key="x.r.fromMs" class="window">
              <TimeButton
                class="time"
                :from-ms="x.r.fromMs"
                @pick="review(analysis.row.player, x.r)"
              />
              <span
                class="plot"
                :style="{ height: `${LANE_PX * x.lanes.length}px` }"
                aria-hidden="true"
              >
                <i v-if="x.band" class="band" :style="x.band"></i>
                <template v-for="(l, i) in x.lanes" :key="i">
                  <i
                    v-for="(b, k) in l.bars"
                    :key="k"
                    class="bar"
                    :style="{
                      ...b,
                      top: `${LANE_PX * i + (LANE_PX - 8) / 2}px`,
                      background: l.tone,
                    }"
                  ></i>
                </template>
              </span>
              <ul class="results shrinks">
                <li
                  v-for="(l, i) in x.lanes"
                  :key="i"
                  :style="{ height: `${LANE_PX}px` }"
                >
                  <i class="dot" :style="{ background: l.tone }"></i>
                  <span class="name shrinks" :title="l.name">{{ l.name }}</span>
                  <b :class="l.result.tone">{{ l.result.text }}</b>
                </li>
              </ul>
            </li>
          </ol>
        </div>
        <p v-for="p in potionsMissed" :key="p.fromMs" class="note">
          <i18n-t
            :keypath="
              p.nearest === undefined ? 'burst.potionAlone' : 'burst.potionMiss'
            "
          >
            <template #name>{{ p.name }}</template>
            <template #at
              ><TimeButton
                :from-ms="p.fromMs"
                precise
                @pick="review(analysis.row.player, potionSpan(p.fromMs))"
              /></template
            >
            <template v-if="p.nearest" #buff>{{ p.nearest.name }}</template>
            <template v-if="p.nearest" #buffAt
              ><TimeButton
                :from-ms="Math.max(0, p.fromMs + p.nearest.offsetMs)"
                precise
                @pick="
                  review(
                    analysis.row.player,
                    potionSpan(Math.max(0, p.fromMs + p.nearest.offsetMs)),
                  )
                "
              /></template
            >
          </i18n-t>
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
    </section>
    <section class="part down gap-12 shrinks" aria-labelledby="burst-fullness">
      <SectionHead
        id="burst-fullness"
        :tip-label="tips.ruleLabel(t('burst.fullness'))"
        :parts="tips.rule('window')"
        >{{
          t("burst.fullness")
        }}</SectionHead
      >
      <WindowTables :analysis="analysis" />
    </section>
  </div>
</template>

<style scoped>
.sub {
  margin: 0;
  font: 600 var(--fs-section) var(--font);
}
/* The totals follow the title on its line, and drop below it when the line is too short. */
.title-line {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 12px;
}
.summary {
  margin: 0;
}
/* Time, scale, results: rows share the parent's columns, so every plot lines up with the axis. */
.chart {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) fit-content(300px);
  column-gap: 16px;
}
.head,
.rows,
.window {
  display: grid;
  grid-column: 1 / -1;
  grid-template-columns: subgrid;
}
.head {
  color: var(--muted);
}
.scale {
  position: relative;
  grid-column: 2;
  height: 18px;
}
.mark {
  position: absolute;
  bottom: 0;
  translate: -50% 0;
}
.mark.end {
  translate: -100% 0;
}
.rows {
  margin: 0;
  padding: 0;
  list-style: none;
}
.window {
  align-items: start;
  padding: 12px 0;
  border-top: 1px solid var(--hair);
}
.time {
  justify-self: start;
}
.plot {
  position: relative;
  display: block;
  border-radius: 2px;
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
/* One line per status beside its lane: the name truncates, the result never wraps. */
.results {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: var(--fs-body);
}
.results li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  white-space: nowrap;
}
.dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.name {
  overflow: hidden;
  color: var(--muted);
  text-overflow: ellipsis;
}
.results b {
  flex: none;
  margin-inline-start: auto;
  padding-inline-start: 8px;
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
  font-weight: 400;
}
.note {
  margin: 0;
  color: var(--muted);
}
/* Phones: time and results on top, the plot across the full width below. */
@media (width < 720px) {
  .chart {
    grid-template-columns: auto minmax(0, 1fr);
    column-gap: 12px;
  }
  .scale {
    grid-column: 1 / -1;
  }
  .window {
    row-gap: 8px;
  }
  .results {
    grid-column: 2;
    grid-row: 1;
  }
  .plot {
    grid-column: 1 / -1;
    grid-row: 2;
  }
}
/* Narrowest phones: the longest result does not fit beside the time, so results take a line. */
@media (width < 360px) {
  .results {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .plot {
    grid-row: 3;
  }
}
</style>
