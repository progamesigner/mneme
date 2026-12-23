<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { mitigationIcon } from "../icons";
import type { RaidwideCoverage, RaidwideReport } from "../raidwides";
import GameIcon from "../ui/GameIcon.vue";
import InfoTip from "../ui/InfoTip.vue";
import ProgressRing from "../ui/ProgressRing.vue";
import { usePull } from "./context";

// One raidwide's mitigation: party mitigation (half the members hit or more) as a ring with one segment per member
// around its icon, then personal mitigation in one group at the end. Each opens who had it, when the report says.
const props = defineProps<{ raid: RaidwideReport }>();
const { t } = useI18n();
const { label } = usePull();
const party = computed(() =>
  props.raid.coverage.filter((c) => c.count * 2 >= props.raid.hit),
);
const personal = computed(() =>
  props.raid.coverage.filter((c) => c.count * 2 < props.raid.hit),
);
const count = (c: RaidwideCoverage) =>
  t("raidwide.count", { name: c.name, n: c.count, hit: props.raid.hit });
const who = (c: RaidwideCoverage, had: boolean) =>
  (props.raid.targets ?? [])
    .filter((m) => m.mitigation.includes(c.id) === had)
    .map((m) => label(m.player))
    .join(t("listSep"));
// Enemy debuffs (kind d) are not in a member's statuses, so who lacked them is unknown.
const knowsWho = (c: RaidwideCoverage) =>
  props.raid.targets !== undefined && c.kind !== "d";
const personalLabel = computed(
  () =>
    `${t("raidwide.personal")}${t("dotSep")}${personal.value.map(count).join(t("listSep"))}`,
);
</script>

<template>
  <span v-if="raid.unmitigated" class="tag bad">{{ t("raidwide.bare") }}</span>
  <span v-for="c in party" :key="c.id" class="mit party">
    <InfoTip :label="count(c)">
      <template #trigger>
        <span class="ring-wrap" aria-hidden="true">
          <ProgressRing
            :value="c.count"
            :max="raid.hit"
            :segments="raid.hit"
            :label="c.name"
            size="icon"
            tone="good"
          >
            <GameIcon :src="mitigationIcon(c.id)" :name="c.name" />
          </ProgressRing>
        </span>
        <span class="name">{{ c.name }}</span>
        <span v-if="c.count < raid.hit" class="miss"
          >{{ c.count }}/{{ raid.hit }}</span
        >
        <span v-else class="visually-hidden">{{ c.count }}/{{ raid.hit }}</span>
      </template>
      <strong class="title">{{ count(c) }}</strong>
      <span v-if="c.count >= raid.hit" class="para">{{
        t("raidwide.allHad")
      }}</span>
      <span v-else-if="knowsWho(c)" class="para">{{
        t("raidwide.without", { names: who(c, false) })
      }}</span>
    </InfoTip>
  </span>
  <span v-if="personal.length" class="mit personal">
    <InfoTip :label="personalLabel">
      <template #trigger>
        <span class="rule" aria-hidden="true"></span>
        <span class="word" aria-hidden="true">{{
          t("raidwide.personal")
        }}</span>
        <GameIcon
          v-for="c in personal"
          :key="c.id"
          :src="mitigationIcon(c.id)"
          :name="c.name"
        />
      </template>
      <strong class="title">{{ t("raidwide.personal") }}</strong>
      <span v-for="c in personal" :key="c.id" class="line">
        <GameIcon :src="mitigationIcon(c.id)" :name="c.name" />
        <span>{{
          knowsWho(c)
            ? t("raidwide.had", { name: c.name, names: who(c, true) })
            : count(c)
        }}</span>
      </span>
    </InfoTip>
  </span>
</template>

<style scoped>
.mit {
  display: inline-flex;
}
/* The tip's button is the whole label, as tall as the hit area, so neighbors never overlap. */
.mit :deep(.custom) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--hit);
  color: var(--text);
  font-size: 13px;
}
.ring-wrap {
  display: inline-flex;
}
/* Missing segments in the stronger neutral line color, so a gap shows at 1x on both themes. */
.ring-wrap :deep(progress) {
  --track: var(--line);
}
.name {
  white-space: nowrap;
}
.miss {
  color: var(--hold);
  font-weight: 700;
  white-space: nowrap;
}
.personal :deep(.custom) {
  gap: 4px;
}
.rule {
  width: 1px;
  height: 16px;
  margin-inline-end: 6px;
  background: var(--line);
}
@media (width < 560px) {
  .rule {
    display: none;
  }
}
.word {
  margin-inline-end: 2px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;
}
.mit .custom:hover .name,
.mit .custom:hover .word {
  text-decoration: underline dotted;
  text-underline-offset: 3px;
}
.title {
  display: block;
  margin-bottom: 4px;
}
.para,
.line {
  display: flex;
  align-items: center;
  gap: 6px;
}
.line + .line {
  margin-top: 4px;
}
</style>
