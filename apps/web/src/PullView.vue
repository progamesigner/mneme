<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import DamageTimeline from "./DamageTimeline.vue";
import { personalAnalysis } from "./personal";
import AdviceCards from "./pull/AdviceCards.vue";
import BottomBar from "./pull/BottomBar.vue";
import BurstPanel from "./pull/BurstPanel.vue";
import CooldownPanel from "./pull/CooldownPanel.vue";
import { PULL, type Span } from "./pull/context";
import DeathSheet from "./pull/DeathSheet.vue";
import EventList from "./pull/EventList.vue";
import FightRail from "./pull/FightRail.vue";
import GaugePanel from "./pull/GaugePanel.vue";
import JobChecksPanel from "./pull/JobChecksPanel.vue";
import JobFindingsPanel from "./pull/JobFindingsPanel.vue";
import MembersTable from "./pull/MembersTable.vue";
import PersonHeader from "./pull/PersonHeader.vue";
import PullHeader from "./pull/PullHeader.vue";
import RaidwideTable from "./pull/RaidwideTable.vue";
import RotationPanel from "./pull/RotationPanel.vue";
import SourcesPanel from "./pull/SourcesPanel.vue";
import TeamFindings from "./pull/TeamFindings.vue";
import type { FileWindow } from "./report";
import { gcdUptime, missedBursts, teamFindings } from "./team";
import { windowPhases } from "./timeline";
import type { FightTrend } from "./trends";
import ContentCard from "./ui/ContentCard.vue";
import InfoTip from "./ui/InfoTip.vue";
import TabStrip from "./ui/TabStrip.vue";

// One summarized window: the team overview, or one member's personal analysis when person is set.
const props = defineProps<{
  window: FileWindow;
  fight: FightTrend<FileWindow> | undefined;
  fights: readonly FightTrend<FileWindow>[];
  label: (player: number) => string;
}>();
const person = defineModel<number | undefined>("person");
const emit = defineEmits<{ select: [key: string]; overview: [] }>();
const { t } = useI18n();
const current = computed(() => props.window);
const timeline = ref<InstanceType<typeof DamageTimeline>>();

const analysis = computed(() =>
  person.value === undefined
    ? undefined
    : personalAnalysis(current.value, person.value),
);
// Opening a member keeps the window, timeline range and cursor; the timeline switches to that member's track.
const openPerson = async (player: number) => {
  person.value = player;
  timeline.value?.choose(player);
  await nextTick();
  const head = document.getElementById("person");
  head?.scrollIntoView({ block: "start" });
  head?.focus({ preventScroll: true });
};
const closePerson = async () => {
  const player = person.value;
  person.value = undefined;
  timeline.value?.choose("team");
  await nextTick();
  document.getElementById(`member-${player}`)?.focus();
};
// Back and Forward set the member from outside: the timeline follows.
watch(person, (p) => timeline.value?.choose(p ?? "team"));
// Another window keeps the member open when they are in it; the timeline resets its view, so choose again.
watch(
  () => current.value.key,
  async () => {
    openDeath.value = undefined;
    if (person.value === undefined) return;
    await nextTick();
    if (analysis.value === undefined) person.value = undefined;
    else timeline.value?.choose(person.value);
  },
);
// Where a jump to the timeline came from, so one button brings the reader back.
const returnTo = shallowRef<{
  from: HTMLElement | undefined;
  scroll: number;
}>();
// Safari does not focus a clicked button, so the last clicked control also counts as the origin.
let lastClicked: HTMLElement | undefined;
const noteClick = (event: MouseEvent) => {
  const target = event.target;
  lastClicked =
    target instanceof Element
      ? (target.closest<HTMLElement>("button, a, [tabindex]") ?? undefined)
      : undefined;
};
onMounted(() => document.addEventListener("click", noteClick, true));
onBeforeUnmount(() => document.removeEventListener("click", noteClick, true));
const review = async (player: number | "team", span: Span) => {
  const active = document.activeElement;
  const from =
    active instanceof HTMLElement && active !== document.body
      ? active
      : lastClicked;
  returnTo.value = {
    from,
    scroll: Math.round(scrollY),
  };
  timeline.value?.focus(player, span.fromMs, span.toMs);
  await nextTick();
  const card = document.getElementById("timeline");
  card?.scrollIntoView({ block: "start" });
  card?.focus({ preventScroll: true });
};
const goBack = () => {
  const back = returnTo.value;
  returnTo.value = undefined;
  if (!back) return;
  scrollTo({ top: back.scroll });
  if (back.from?.isConnected) back.from.focus({ preventScroll: true });
};
// Another pull or member is another page: the way back no longer applies.
watch([() => current.value.key, person], () => {
  returnTo.value = undefined;
});
// The death whose recap sheet is open; App keeps it so Back closes the sheet.
const openDeath = defineModel<number | undefined>("death");
const showDeath = (i: number) => {
  openDeath.value = i;
};
provide(PULL, {
  window: current,
  label: (player) => props.label(player),
  review: (player, span) => void review(player, span),
  showDeath,
  openPerson: (player) => void openPerson(player),
});

// Per member: GCD uptime and missed party burst windows, from the memoized personal analysis.
const checks = computed(() =>
  current.value.rows.map((row) => {
    const a = personalAnalysis(current.value, row.player);
    return {
      player: row.player,
      uptime: gcdUptime(a?.idle),
      idleMs: a?.idle?.idleMs ?? 0,
      missed: missedBursts(a?.burst),
    };
  }),
);
const findings = computed(() => teamFindings(current.value, checks.value));
const tab = ref("members");
const tabs = computed(() => [
  { key: "members", label: t("pull.tab.members") },
  {
    key: "raid",
    label: t("pull.tab.raid"),
    badge: current.value.raidwides.filter((r) => r.unmitigated).length,
  },
  { key: "events", label: t("pull.tab.events") },
]);
const showRaidwides = async () => {
  tab.value = "raid";
  await nextTick();
  const strip = document.getElementById("pull-tab-raid");
  strip?.scrollIntoView({ block: "center" });
  strip?.focus({ preventScroll: true });
};
// Party buff uptime columns are extra detail, shown on request; split shows one column per status id.
const showBuffs = ref(false);
const splitIds = ref(false);
// The P1, P2 labels only appear on the timeline when downtime splits the pull.
const phased = computed(() => windowPhases(current.value).length > 1);
const canSplit = computed(
  () => current.value.partyBuffs.length !== current.value.mergedBuffs.length,
);
</script>

<template>
  <div class="pull">
    <FightRail
      class="rail"
      :fights="fights"
      :current="current.key"
      @select="emit('select', $event)"
    />
    <div class="main">
      <template v-if="analysis">
        <PersonHeader :analysis="analysis" @back="closePerson" />
        <AdviceCards :analysis="analysis" />
      </template>
      <template v-else>
        <PullHeader
          :window="current"
          :fight="fight"
          @select="emit('select', $event)"
        />
        <TeamFindings :findings="findings" @raidwides="showRaidwides" />
      </template>
      <DamageTimeline
        ref="timeline"
        :window="current"
        :label="label"
        @death="showDeath"
      >
        <template #tools>
          <button
            v-if="returnTo"
            type="button"
            class="btn outline small"
            @click="goBack"
          >
            {{ t("timeline.returnTo") }}
          </button>
        </template>
      </DamageTimeline>
      <div v-if="analysis" class="panels">
        <!-- Tables that need width span both columns; the two short panels share a row. -->
        <JobFindingsPanel :analysis="analysis" class="wide" />
        <RotationPanel :analysis="analysis" class="wide" />
        <BurstPanel :analysis="analysis" class="wide" />
        <JobChecksPanel :analysis="analysis" class="wide" />
        <GaugePanel :analysis="analysis" />
        <ContentCard :title="t('person.deaths')" heading-id="person-deaths">
          <EventList :player="analysis.row.player" />
        </ContentCard>
        <CooldownPanel :analysis="analysis" class="wide" />
        <SourcesPanel :analysis="analysis" class="wide" />
      </div>
      <ContentCard v-else flush tag="section" :aria-label="t('pull.details')">
        <TabStrip
          v-model="tab"
          :tabs="tabs"
          :label="t('pull.details')"
          id-prefix="pull"
        >
          <template #tools>
            <template v-if="tab === 'members' && current.mergedBuffs.length">
              <label class="switch">
                <input
                  v-model="showBuffs"
                  type="checkbox"
                  switch
                  role="switch"
                  :aria-checked="showBuffs"
                >
                {{ t("members.buffs") }}
              </label>
              <!-- Always offered; disabled when no merged column holds more than one id. -->
              <label
                v-if="showBuffs"
                class="switch"
                :title="
                  t(canSplit ? 'members.splitTip' : 'members.nothingToSplit')
                "
              >
                <input
                  v-model="splitIds"
                  type="checkbox"
                  switch
                  role="switch"
                  :aria-checked="splitIds"
                  :disabled="!canSplit"
                >
                {{ t("members.splitIds") }}
              </label>
            </template>
            <InfoTip v-else-if="tab === 'raid'" :label="t('raidwide.tip')">{{
              t("raidwide.note")
            }}</InfoTip>
            <span v-else-if="tab === 'events' && phased" class="tool-note">
              {{ t("events.phasesLead") }}
              <InfoTip :label="t('events.phasesTip')">{{
                t("events.phases")
              }}</InfoTip>
            </span>
          </template>
        </TabStrip>
        <div
          :id="`pull-panel-${tab}`"
          role="tabpanel"
          :aria-labelledby="`pull-tab-${tab}`"
          :class="{ padded: tab === 'events' }"
        >
          <MembersTable
            v-if="tab === 'members'"
            :fight="fight"
            :checks="checks"
            :show-buffs="showBuffs"
            :split-ids="splitIds"
          />
          <RaidwideTable v-else-if="tab === 'raid'" />
          <EventList v-else />
        </div>
      </ContentCard>
    </div>
    <BottomBar
      :window="current"
      :fight="fight"
      :person="person"
      :label="label"
      @back="person === undefined ? emit('overview') : closePerson()"
      @select="emit('select', $event)"
      @person="openPerson"
    />
    <DeathSheet
      :index="openDeath"
      @show="showDeath"
      @close="openDeath = undefined"
    />
  </div>
</template>

<style scoped>
.pull {
  display: grid;
  grid-template-columns: minmax(200px, 240px) minmax(0, 1fr);
  align-items: start;
  gap: 32px;
}
.rail {
  position: sticky;
  top: 72px;
  max-height: calc(100dvh - 96px);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.main {
  display: grid;
  gap: 24px;
  min-width: 0;
}
.panels {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
  align-items: stretch;
  gap: 16px;
}
.wide {
  grid-column: 1 / -1;
}
.tool-note {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--muted);
  font-size: 13px;
}
.padded {
  padding: 4px 16px 12px;
}
/* Narrow screens choose fights in the top bar and move between pulls from the bottom bar. */
@media (width < 760px) {
  .pull {
    grid-template-columns: minmax(0, 1fr);
    padding-block-end: calc(56px + env(safe-area-inset-bottom, 0px));
  }
  .rail {
    display: none;
  }
  /* Focused elements scroll clear of the fixed bar. */
  :global(html:has(nav.bottom)) {
    scroll-padding-block-end: calc(64px + env(safe-area-inset-bottom, 0px));
  }
}
</style>
