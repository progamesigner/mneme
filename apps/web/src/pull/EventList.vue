<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { RaidwideReport } from "../raidwides";
import { type WindowEvent, windowEvents } from "../timeline";
import EventMark from "../ui/EventMark.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePull, usePullText } from "./context";

// The pull's events in time order: raidwides (with what mitigated them), deaths (with who raised them and when),
// phases and downtime. filters keeps only some kinds; range keeps only that stretch; player narrows the list to
// one member's deaths.
const props = defineProps<{
  player?: number;
  filters?: readonly string[] | undefined;
  range?: readonly [number, number] | undefined;
}>();
const { t } = useI18n();
const { number, elapsed, percent, skillName } = useFormat();
const { window, label, review, showDeath } = usePull();
const { jobOf, sourceText, recapName, reviveOf } = usePullText();
type Row =
  WindowEvent | { kind: "raidwide"; offsetMs: number; raid: RaidwideReport };
const FILTER = {
  raidwide: "raid",
  death: "death",
  phase: "phase",
  downtime: "phase",
  revive: "death",
} as const;
// Revives are told on their death's row, so they get no row of their own.
const events = computed<readonly Row[]>(() => {
  if (props.player !== undefined)
    return windowEvents(window.value).filter(
      (e) => e.kind === "death" && e.player === props.player,
    );
  const raids: Row[] = window.value.raidwides.map((raid) => ({
    kind: "raidwide",
    offsetMs: raid.offsetMs,
    raid,
  }));
  const r = props.range;
  return [
    ...windowEvents(window.value).filter((e) => e.kind !== "revive"),
    ...raids,
  ]
    .filter((e) => !props.filters || props.filters.includes(FILTER[e.kind]))
    .filter((e) => !r || (e.offsetMs >= r[0] && e.offsetMs <= r[1]))
    .sort((a, b) => a.offsetMs - b.offsetMs);
});
const mark = (e: Row) =>
  e.kind === "death"
    ? "death"
    : e.kind === "raidwide"
      ? e.raid.unmitigated
        ? "bare"
        : "covered"
      : undefined;
const kind = (e: Row) => t(`events.kind.${e.kind}`);
const text = (e: Row) => {
  if (e.kind === "phase") return t("event.phase", { n: e.phase });
  if (e.kind === "downtime")
    return t("event.downtime", { to: elapsed(e.toMs) });
  if (e.kind === "revive") return "";
  if (e.kind === "raidwide")
    return [
      skillName(e.raid.actionId, e.raid.action),
      t("raidwide.hitCount", { n: e.raid.hit }),
      e.raid.lowest === undefined
        ? ""
        : t("events.lowest", { p: percent(e.raid.lowest) }),
    ]
      .filter(Boolean)
      .join(t("partSep"));
  const b = e.blow;
  const blow = b
    ? t("event.blow", {
        source:
          b.source.kind === "none"
            ? ""
            : t("event.blowSource", { source: sourceText(b.source) }),
        action: recapName(b),
        damage: number(b.damage),
        hp: b.hp === undefined ? "" : t("event.blowHp", { hp: number(b.hp) }),
      })
    : t("event.noBlow");
  return t("event.death", {
    player: label(e.player),
    job: jobOf(e.player),
    blow,
  });
};
// Mitigation on a raidwide, most members covered first, each with how many of those hit it covered.
const cover = (r: RaidwideReport) =>
  r.coverage
    .map((c) => t("raidwide.count", { name: c.name, n: c.count, hit: r.hit }))
    .join(t("listSep"));
const span = (e: Row) => ({
  fromMs: e.kind === "death" ? e.offsetMs - 10000 : e.offsetMs,
  toMs: e.kind === "downtime" ? e.toMs : e.offsetMs + 2000,
});
const afterEnd = (e: Row) =>
  e.kind === "death" && window.value.deaths[e.deathIndex]?.afterEnd;
const empty = computed(() =>
  props.player !== undefined
    ? t("deaths.none")
    : props.range
      ? t("events.noneInRange")
      : props.filters && props.filters.length === 0
        ? t("events.noneChosen")
        : t("events.none"),
);
</script>

<template>
  <div class="events">
    <p v-if="events.length === 0" class="note">{{ empty }}</p>
    <ol v-else>
      <li v-for="(e, i) in events" :key="i" :class="e.kind">
        <TimeButton
          class="time"
          :from-ms="e.offsetMs"
          @pick="review(player ?? 'team', span(e))"
        />
        <span class="kind"
          ><EventMark v-if="mark(e)" :kind="mark(e) ?? 'death'" />{{
            kind(e)
          }}</span
        >
        <span class="text">
          {{ text(e) }}
          <span v-if="afterEnd(e)" class="tag">{{ t("deaths.afterEnd") }}</span>
          <span
            v-if="e.kind === 'death' && reviveOf(e.deathIndex)"
            class="revived"
            >{{
              reviveOf(e.deathIndex)
            }}</span
          >
          <template v-if="e.kind === 'raidwide'">
            <span v-if="e.raid.unmitigated" class="tag bad">{{
              t("raidwide.bare")
            }}</span>
            <span v-if="e.raid.coverage.length" class="cover">{{
              cover(e.raid)
            }}</span>
          </template>
        </span>
        <button
          v-if="e.kind === 'death'"
          type="button"
          class="btn small"
          aria-haspopup="dialog"
          @click="showDeath(e.deathIndex)"
        >
          {{ t("events.recap") }}
        </button>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.events {
  display: grid;
  gap: 8px;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 5.5em 7.5em minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  min-height: 44px;
  padding: 6px 0;
  border-bottom: 1px solid var(--hair);
  font-size: 14px;
}
li:last-child {
  border-bottom: 0;
}
.time {
  justify-self: start;
}
.kind {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
}
.death .kind {
  color: var(--bad);
}
.phase .kind {
  color: var(--accent);
}
.downtime .kind,
.raidwide .kind {
  color: var(--muted);
}
.text {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
}
.revived {
  color: var(--good);
  font-size: 13px;
  font-weight: 600;
}
.cover {
  color: var(--good);
  font-size: 13px;
}
@media (width < 560px) {
  li {
    grid-template-columns: 5.5em minmax(0, 1fr);
  }
  .text,
  li > .btn {
    grid-column: 2;
  }
  li > .btn {
    justify-self: start;
  }
}
</style>
