<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { isWipe, type RaidwideReport } from "../raidwides";
import { type WindowEvent, windowEvents } from "../timeline";
import AmountText from "../ui/AmountText.vue";
import EventMark from "../ui/EventMark.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePull, usePullText } from "./context";
import { eventSpan } from "./event-span";
import MitigationTags from "./MitigationTags.vue";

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
  // A raidwide row writes its own detail, around the average amount.
  if (e.kind === "phase" || e.kind === "raidwide") return "";
  if (e.kind === "downtime")
    return t("event.downtime", { to: elapsed(e.toMs) });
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
const span = (e: Row) =>
  eventSpan(e, window.value.durationMs ?? Number.POSITIVE_INFINITY);
// Lowest HP under 30% is a close call; a wipe attack is not one the party could avoid.
const low = (r: RaidwideReport) =>
  !isWipe(r) && r.lowest !== undefined && r.lowest < 0.3;
const afterEnd = (e: Row) =>
  e.kind === "death" && window.value.deaths[e.deathIndex]?.afterEnd;
const empty = computed(() =>
  props.player !== undefined
    ? t("deaths.none")
    : props.range
      ? t("events.noneInRange")
      : props.filters && props.filters.length === 0
        ? t("events.noneChosen")
        : props.filters?.length === 1 && props.filters[0] === "raid"
          ? t("events.noRaidwide")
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
          <small v-if="e.kind === 'raidwide'"
            >{{ t("raidwide.hitCount", { n: e.raid.hit }) }}{{ t("partSep") }}{{
              t("events.average")
            }}
            <AmountText
              :value="Math.round(e.raid.damage / e.raid.hit)"
            /><template v-if="e.raid.lowest !== undefined"
              >{{ t("partSep")
              }}<span :class="{ low: low(e.raid) }">{{
                t("events.lowest", { p: percent(e.raid.lowest) })
              }}</span></template
            ></small
          >
          <small v-else-if="detail(e)">{{ detail(e) }}</small>
        </span>
        <span class="end">
          <span v-if="afterEnd(e)" class="tag">{{ t("deaths.afterEnd") }}</span>
          <span v-if="e.kind === 'raidwide' && isWipe(e.raid)" class="tag">{{
            t("raidwide.wipe")
          }}</span>
          <MitigationTags v-else-if="e.kind === 'raidwide'" :raid="e.raid" />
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
  /* The title keeps 12em; mitigation takes the rest of the row and wraps only past it. */
  grid-template-columns: 4.5em 14px minmax(min(12em, 100%), 1fr) auto;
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
.what small .low {
  color: var(--bad);
  font-weight: 600;
}
.end {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 0 14px;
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
    column-gap: 10px;
    padding-inline: 12px;
  }
  .end {
    grid-column: 3;
    justify-content: flex-start;
    gap: 0 10px;
  }
  .end:empty {
    display: none;
  }
}
</style>
