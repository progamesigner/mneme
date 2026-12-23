<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { isWipe, type RaidwideReport } from "../raidwides";
import { type WindowEvent, windowEvents } from "../timeline";
import EventMark from "../ui/EventMark.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePull, usePullText } from "./context";

// Events in time order: time, mark, what over its detail, a tag or action; filters, range and player narrow it.
const props = defineProps<{
  player?: number;
  filters?: readonly string[] | undefined;
  range?: readonly [number, number] | undefined;
}>();
const { t } = useI18n();
const { number, elapsed, percent, skillName } = useFormat();
const { window, label, review, showDeath } = usePull();
const { jobOf, sourceText, recapName } = usePullText();
type Row =
  WindowEvent | { kind: "raidwide"; offsetMs: number; raid: RaidwideReport };
const FILTER = {
  raidwide: "raid",
  death: "death",
  revive: "death",
  phase: "phase",
  downtime: "phase",
} as const;
const events = computed<readonly Row[]>(() => {
  const all = windowEvents(window.value);
  if (props.player !== undefined)
    return all.filter(
      (e) =>
        (e.kind === "death" || e.kind === "revive") &&
        e.player === props.player,
    );
  const raids: Row[] = window.value.raidwides.map((raid) => ({
    kind: "raidwide",
    offsetMs: raid.offsetMs,
    raid,
  }));
  const r = props.range;
  return [...all, ...raids]
    .filter((e) => !props.filters || props.filters.includes(FILTER[e.kind]))
    .filter((e) => !r || (e.offsetMs >= r[0] && e.offsetMs <= r[1]))
    .sort((a, b) => a.offsetMs - b.offsetMs);
});
const mark = (e: Row) =>
  e.kind !== "raidwide"
    ? e.kind
    : isWipe(e.raid)
      ? "wipe"
      : e.raid.unmitigated
        ? "bare"
        : "covered";
// The death a revive ends: that player's last death before it.
const downFor = (e: Extract<Row, { kind: "revive" }>) =>
  window.value.deaths.findLast(
    (d) => d.player === e.player && d.offsetMs <= e.offsetMs,
  );
const title = (e: Row) => {
  if (e.kind === "phase") return t("event.phase", { n: e.phase });
  if (e.kind === "downtime") return t("event.downtimeTitle");
  if (e.kind === "raidwide") return skillName(e.raid.actionId, e.raid.action);
  if (e.kind === "revive")
    return t("event.reviveTitle", { player: label(e.player) });
  return t("event.deathTitle", {
    player: label(e.player),
    job: jobOf(e.player),
  });
};
const detail = (e: Row) => {
  if (e.kind === "phase") return "";
  if (e.kind === "downtime")
    return t("event.downtime", { to: elapsed(e.toMs) });
  if (e.kind === "raidwide")
    return [
      t("raidwide.hitCount", { n: e.raid.hit }),
      e.raid.lowest === undefined
        ? ""
        : t("events.lowest", { p: percent(e.raid.lowest) }),
    ]
      .filter(Boolean)
      .join(t("partSep"));
  if (e.kind === "revive") {
    const down = downFor(e);
    return [
      e.raiser === undefined
        ? ""
        : t("event.raisedBy", { raiser: label(e.raiser) }),
      down
        ? t("event.downFor", {
            s: ((e.offsetMs - down.offsetMs) / 1000).toFixed(1),
          })
        : "",
    ]
      .filter(Boolean)
      .join(t("partSep"));
  }
  const b = e.blow;
  if (!b) return t("event.noBlow");
  return [
    b.source.kind === "none"
      ? recapName(b)
      : t("event.blowBy", {
          source: sourceText(b.source),
          action: recapName(b),
        }),
    `−${number(b.damage)}`,
    b.hp === undefined
      ? ""
      : b.maxHp
        ? t("event.blowShare", { p: percent(b.hp / b.maxHp) })
        : t("event.blowHp", { hp: number(b.hp) }),
  ]
    .filter(Boolean)
    .join(t("partSep"));
};
const cover = (r: RaidwideReport) =>
  r.coverage.map((c) =>
    t("raidwide.count", { name: c.name, n: c.count, hit: r.hit }),
  );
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
        <EventMark class="mark" :kind="mark(e)" />
        <span class="what">
          <b>{{ title(e) }}</b>
          <small v-if="detail(e)">{{ detail(e) }}</small>
        </span>
        <span class="end">
          <span v-if="afterEnd(e)" class="tag">{{ t("deaths.afterEnd") }}</span>
          <span v-if="e.kind === 'raidwide' && isWipe(e.raid)" class="tag">{{
            t("raidwide.wipe")
          }}</span>
          <template v-else-if="e.kind === 'raidwide'">
            <span v-if="e.raid.unmitigated" class="tag bad">{{
              t("raidwide.bare")
            }}</span>
            <span
              v-for="c in e.raid.unmitigated ? [] : cover(e.raid)"
              :key="c"
              class="tag good"
              >{{
                c
              }}</span
            >
          </template>
          <span v-else-if="e.kind === 'downtime'" class="tag">{{
            t("event.noGcd")
          }}</span>
          <button
            v-else-if="e.kind === 'death'"
            type="button"
            class="link"
            aria-haspopup="dialog"
            @click="showDeath(e.deathIndex)"
          >
            {{ t("event.recap") }}
          </button>
        </span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.note {
  margin: 0;
  padding: 12px 16px;
}
ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: 4.5em 14px minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 12px;
  box-sizing: border-box;
  min-height: 52px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--hair);
  font-size: 14px;
}
li:last-child {
  border-bottom: 0;
}
.time {
  justify-self: start;
}
.mark {
  justify-self: center;
}
.what {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
  overflow-wrap: anywhere;
}
.what b {
  font-weight: 600;
}
.what small {
  color: var(--muted);
  font-size: 13px;
}
.end {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 6px;
  max-width: 22em;
}
.end .tag {
  white-space: normal;
}
.end .link {
  min-height: var(--hit);
  white-space: nowrap;
}
@media (width < 560px) {
  li {
    grid-template-columns: 4.5em 14px minmax(0, 1fr);
  }
  .end {
    grid-column: 3;
    justify-content: flex-start;
    max-width: none;
  }
  .end:empty {
    display: none;
  }
}
</style>
