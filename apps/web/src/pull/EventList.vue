<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { type WindowEvent, windowEvents } from "../timeline";
import InfoTip from "../ui/InfoTip.vue";
import { usePull, usePullText } from "./context";

// The pull's main events in time order: phases, downtime and deaths (with who raised them and when).
// player narrows the list to one member's deaths.
const props = defineProps<{ player?: number }>();
const { t } = useI18n();
const { number, elapsed } = useFormat();
const { window, label, review, showDeath } = usePull();
const { jobOf, sourceText, recapName, reviveOf } = usePullText();
// Revives are told on their death's row, so they get no row of their own.
const events = computed(() =>
  windowEvents(window.value).filter((e) =>
    props.player === undefined
      ? e.kind !== "revive"
      : e.kind === "death" && e.player === props.player,
  ),
);
const kind = (e: WindowEvent) => t(`events.kind.${e.kind}`);
const text = (e: WindowEvent) => {
  if (e.kind === "phase") return t("event.phase", { n: e.phase });
  if (e.kind === "downtime")
    return t("event.downtime", { to: elapsed(e.toMs) });
  if (e.kind === "revive") return "";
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
const span = (e: WindowEvent) => ({
  fromMs: e.kind === "death" ? e.offsetMs - 10000 : e.offsetMs,
  toMs: e.kind === "downtime" ? e.toMs : e.offsetMs + 2000,
});
const afterEnd = (e: WindowEvent) =>
  e.kind === "death" && window.value.deaths[e.deathIndex]?.afterEnd;
</script>

<template>
  <div class="events">
    <p v-if="events.length === 0" class="note">
      {{ player === undefined ? t("events.none") : t("deaths.none") }}
    </p>
    <ol v-else>
      <li v-for="(e, i) in events" :key="i" :class="e.kind">
        <button
          type="button"
          class="time"
          :aria-label="t('events.jump', { at: elapsed(e.offsetMs) })"
          @click="review(player ?? 'team', span(e))"
        >
          {{ elapsed(e.offsetMs) }}
        </button>
        <span class="kind">{{ kind(e) }}</span>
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
    <p
      v-if="player === undefined && events.some((e) => e.kind === 'phase')"
      class="note"
    >
      {{ t("events.phasesLead") }}
      <InfoTip :label="t('events.phasesTip')">{{ t("events.phases") }}</InfoTip>
    </p>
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
  grid-template-columns: 4em 5em minmax(0, 1fr) auto;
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
  font-size: 13px;
  font-weight: 700;
}
.death .kind {
  color: var(--bad);
}
.phase .kind {
  color: var(--accent);
}
.downtime .kind {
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
@media (width < 560px) {
  li {
    grid-template-columns: 4em minmax(0, 1fr);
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
