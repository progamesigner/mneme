<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BurstCell } from "../burst";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import InfoTip from "../ui/InfoTip.vue";
import TimeButton from "../ui/TimeButton.vue";
import WindowTables from "./WindowTables.vue";

// The burst tab: each party buff window down, with a small time chart per burst status (the window in purple, the
// use as a tick) and the result; potions that missed every window; then the job's own buff windows.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName } = useFormat();
const { review } = usePull();
// The chart runs from shortly before the window to well after it, so a late use still shows.
const BEFORE_MS = 5000;
const AFTER_MS = 15000;
const table = computed(() => props.analysis.burstRows);
const potionsMissed = computed(
  () => props.analysis.burst?.potions.filter((p) => p.coveredMs === 0) ?? [],
);
const statusName = (s: { actionId: number; name: string }) =>
  s.actionId ? skillName(s.actionId, s.name) : s.name;
const text = (c: BurstCell) => {
  if (c.kind === "hit") return { tone: "good", text: t("check.onTime") };
  if (c.kind === "late")
    return { tone: "hold", text: t("burst.late", { s: seconds(c.lateMs) }) };
  if (c.kind === "miss")
    return {
      tone: "hold",
      text:
        c.atMs === undefined
          ? t("burst.unused")
          : t("burst.usedAt", { at: elapsed(c.atMs) }),
    };
  return { tone: "muted", text: "—" };
};
const rows = computed(() =>
  (table.value?.rows ?? []).map((r) => {
    const from = r.fromMs - BEFORE_MS;
    const span = r.toMs + AFTER_MS - from;
    const pos = (ms: number) =>
      `${(Math.min(span, Math.max(0, ms - from)) / span) * 100}%`;
    const worst =
      r.cells.find((c) => c.kind === "miss") ??
      r.cells.find((c) => c.kind === "late") ??
      r.cells.find((c) => c.kind === "hit");
    return {
      r,
      band: {
        left: pos(r.fromMs),
        width: `${((r.toMs - r.fromMs) / span) * 100}%`,
      },
      lanes: r.cells.map((c, i) => ({
        name: statusName(table.value?.statuses[i] ?? { actionId: 0, name: "" }),
        kind: c.kind,
        at: c.kind === "none" || c.atMs === undefined ? undefined : pos(c.atMs),
        ...text(c),
      })),
      result: worst ? text(worst) : { tone: "muted", text: "—" },
      potion: r.potion.kind === "hit",
    };
  }),
);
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
      <ul class="key" aria-hidden="true">
        <li><i class="band"></i>{{ t("burst.window") }}</li>
        <li><i class="tick"></i>{{ t("check.used") }}</li>
        <li><i class="tick late"></i>{{ t("check.usedLate") }}</li>
      </ul>
      <ol class="windows">
        <li v-for="x in rows" :key="x.r.fromMs" class="window">
          <TimeButton
            :from-ms="x.r.fromMs"
            :to-ms="x.r.toMs"
            @pick="review(analysis.row.player, x.r)"
          />
          <div class="lanes">
            <div v-for="(l, i) in x.lanes" :key="i" class="lane">
              <span class="name">{{ l.name }}</span>
              <span class="chart" aria-hidden="true">
                <i class="band" :style="x.band"></i>
                <i
                  v-if="l.at !== undefined"
                  class="tick"
                  :class="{ late: l.kind !== 'hit' }"
                  :style="{ left: l.at }"
                ></i>
              </span>
              <span class="cell" :class="l.tone">{{ l.text }}</span>
            </div>
            <p v-if="x.potion" class="potion">
              {{ t("burst.potionColumn") }}・{{ t("check.onTime") }}
            </p>
          </div>
          <b class="result" :class="x.result.tone">{{ x.result.text }}</b>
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
    <h3 class="sub">{{ t("check.jobWindows") }}</h3>
    <WindowTables :analysis="analysis" />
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
.key {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: var(--fs-label);
}
.key li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.windows {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.window {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: start;
  gap: 8px 12px;
  padding: 10px 0;
  border-top: 1px solid var(--hair);
}
.lanes {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.lane {
  display: grid;
  grid-template-columns: minmax(0, 9em) minmax(60px, 1fr) minmax(0, 8em);
  align-items: center;
  gap: 8px;
  font-size: var(--fs-label);
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chart {
  position: relative;
  height: 14px;
  border-radius: 3px;
  background: var(--raise);
}
.band {
  position: absolute;
  top: 0;
  bottom: 0;
  display: inline-block;
  border-radius: 2px;
  background: color-mix(in srgb, var(--buff) 22%, transparent);
}
.tick {
  position: absolute;
  top: 1px;
  bottom: 1px;
  display: inline-block;
  width: 3px;
  margin-inline-start: -1px;
  border-radius: 1px;
  background: var(--accent);
}
/* In the key above the windows, the marks sit in the text. */
.key .band {
  width: 14px;
  height: 10px;
}
.key .tick {
  position: static;
  height: 12px;
}
.tick.late {
  background: var(--hold);
}
.cell {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.good {
  color: var(--good);
}
.hold {
  color: var(--hold);
}
.muted {
  color: var(--muted);
}
.result {
  font-size: 14px;
  white-space: nowrap;
}
.potion {
  margin: 0;
  color: var(--muted);
  font-size: var(--fs-label);
}
.sub {
  margin: 8px 0 0;
  font-size: 15px;
}
.note {
  margin: 0;
  color: var(--muted);
}
/* Narrow: the result moves under the time, the lanes take the full width. */
@media (width < 560px) {
  .window {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .lanes {
    grid-column: 1 / -1;
    grid-row: 2;
  }
  .lane {
    grid-template-columns: minmax(0, 6em) minmax(40px, 1fr) minmax(0, 6em);
  }
}
</style>
