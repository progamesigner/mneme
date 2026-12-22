<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  toRaw,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import PersonView from "./PersonView.vue";
import { personalAnalysis } from "./personal";
import { PULL, type Span } from "./pull/context";
import DeathSheet from "./pull/DeathSheet.vue";
import EventList from "./pull/EventList.vue";
import MembersTable from "./pull/MembersTable.vue";
import TeamFindings from "./pull/TeamFindings.vue";
import type { FileWindow } from "./report";
import type { Support } from "./support";
import {
  gcdUptime,
  type MemberMetric,
  missedBursts,
  pullStanding,
  pullSummary,
  teamFindings,
} from "./team";
import { windowPhases } from "./timeline";
import PullTimeline from "./timeline/PullTimeline.vue";
import type { FightTrend } from "./trends";
import AttemptStrip from "./ui/AttemptStrip.vue";
import ContentCard from "./ui/ContentCard.vue";
import FilterChips from "./ui/FilterChips.vue";
import InfoTip from "./ui/InfoTip.vue";
import ProgressRing from "./ui/ProgressRing.vue";
import SegmentedControl from "./ui/SegmentedControl.vue";
import SummaryCard from "./ui/SummaryCard.vue";
import SwitchList from "./ui/SwitchList.vue";
import TabStrip from "./ui/TabStrip.vue";
import ToggleSwitch from "./ui/ToggleSwitch.vue";
import VerifyMark from "./ui/VerifyMark.vue";

// One summarized window: the team overview, or one member's personal analysis when person is set.
const props = defineProps<{
  window: FileWindow;
  fight: FightTrend<FileWindow> | undefined;
  fights: readonly FightTrend<FileWindow>[];
  label: (player: number) => string;
  support?: (file: number) => Support | undefined;
}>();
const person = defineModel<number | undefined>("person");
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { number, percent, remaining, duration, startDay, startTime } =
  useFormat();
const current = computed(() => props.window);
const timeline = ref<InstanceType<typeof PullTimeline>>();
const personView = ref<InstanceType<typeof PersonView>>();
// The stretch chosen on the timeline; the members table and the events count only it.
const range = ref<[number, number]>();

const analysis = computed(() =>
  person.value === undefined
    ? undefined
    : personalAnalysis(current.value, person.value),
);
// Opening a member keeps the window, timeline range and cursor; the timeline switches to that member's track.
const openPerson = async (player: number) => {
  person.value = player;
  await nextTick();
  const head = document.getElementById("person");
  head?.scrollIntoView({ block: "start" });
  head?.focus({ preventScroll: true });
};
// Another window keeps the member open when they are in it.
watch(
  () => current.value.key,
  async () => {
    openDeath.value = undefined;
    range.value = undefined;
    if (person.value === undefined) return;
    await nextTick();
    if (analysis.value === undefined) person.value = undefined;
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
const review = async (span: Span) => {
  const active = document.activeElement;
  const from =
    active instanceof HTMLElement && active !== document.body
      ? active
      : lastClicked;
  returnTo.value = { from, scroll: Math.round(scrollY) };
  (timeline.value ?? personView.value)?.focus(span.fromMs, span.toMs);
  await nextTick();
  const head = document.getElementById("timeline");
  head?.scrollIntoView({ block: "start" });
  head?.focus({ preventScroll: true });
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
// The members table's scale a member was opened from orders the person page's member list.
const orderBy = ref<MemberMetric>();
provide(PULL, {
  window: current,
  label: (player) => props.label(player),
  review: (_player, span) => void review(span),
  showDeath,
  openPerson: (player) => {
    if (person.value === undefined)
      orderBy.value = tab.value === "members" ? metric.value : undefined;
    void openPerson(player);
  },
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
// The key card whose stretch is selected now; it lets go once the range is changed some other way.
const picked = shallowRef<{ index: number; range: [number, number] }>();
const pressed = computed(() =>
  picked.value && range.value && toRaw(range.value) === picked.value.range
    ? picked.value.index
    : undefined,
);
const pick = async (index: number, span: Span) => {
  if (pressed.value === index) {
    picked.value = undefined;
    range.value = undefined;
    return;
  }
  await review(span);
  if (range.value) picked.value = { index, range: toRaw(range.value) };
};

// The pulls of this fight, for the strip and the summary cards.
const pulls = computed(() => props.fight?.pulls ?? []);
const index = computed(() =>
  pulls.value.findIndex((p) => p.window.key === current.value.key),
);
const attempts = computed(() =>
  pulls.value.map((p) => ({
    number: p.number,
    remaining: p.remaining,
    clear: p.window.outcome === "clear",
  })),
);
const open = (i: number) => {
  const p = pulls.value[i];
  if (p) emit("select", p.window.key);
};
const fightTitle = computed(
  () =>
    current.value.progress?.name ||
    current.value.zone?.name ||
    t("groups.unknownZone"),
);
const pull = computed(() => pulls.value[index.value]);
const title = computed(() =>
  pull.value ? t("session.pull", { n: pull.value.number }) : fightTitle.value,
);
const left = computed(() =>
  current.value.progress
    ? current.value.progress.hp / current.value.progress.maxHp
    : undefined,
);
const phases = computed(() => windowPhases(current.value).length);
const standing = computed(() =>
  pullStanding(
    pulls.value.map((p) => p.window),
    current.value.key,
  ),
);
// "12 月 20 日・21:42 開打・打了 8:42・最接近的一次滅團"; a phone drops the day and puts the standing on its own line.
const meta = computed(() => ({
  day: startDay(current.value.startMs),
  times: [
    startTime(current.value.startMs)
      ? t("pull.startedAt", { at: startTime(current.value.startMs) })
      : "",
    t("pull.lasted", { time: duration(current.value.durationMs) }),
  ]
    .filter(Boolean)
    .join(t("dotSep")),
  standing: standing.value ? t(`pull.standing.${standing.value}`) : "",
}));
const support = computed(() => props.support?.(current.value.file));
// Each pull's headline numbers; the shown pull's place among them is the card's rank.
const summaries = computed(() =>
  (pulls.value.length ? pulls.value.map((p) => p.window) : [current.value]).map(
    pullSummary,
  ),
);
const here = computed(() => Math.max(0, index.value));
const mine = computed(() => pullSummary(current.value));

const tab = ref("members");
const tabs = computed(() => [
  { key: "members", label: t("pull.tab.members") },
  { key: "events", label: t("pull.tab.events") },
]);
const metric = ref<MemberMetric>("dps");
const metrics = computed(() => [
  { key: "dps", label: "DPS" },
  { key: "taken", label: t("pull.scaleTaken") },
  { key: "heal", label: t("pull.scaleHeal") },
]);
const filters = ref<readonly string[]>(["raid", "death", "phase"]);
const filterOptions = computed(() => [
  { key: "raid", label: t("events.filterRaid") },
  { key: "death", label: t("events.filterDeath") },
  { key: "phase", label: t("events.filterPhase") },
]);
// A key card's link to the raidwides: the events, with raidwides shown.
const showRaidwides = async () => {
  tab.value = "events";
  if (!filters.value.includes("raid"))
    filters.value = [...filters.value, "raid"];
  await nextTick();
  const strip = document.getElementById("pull-tab-events");
  strip?.scrollIntoView({ block: "center" });
  strip?.focus({ preventScroll: true });
};
// Party buff uptime columns are extra detail, shown on request; split shows one column per status id.
const showBuffs = ref(false);
const splitIds = ref(false);
const canSplit = computed(
  () => current.value.partyBuffs.length !== current.value.mergedBuffs.length,
);
</script>

<template>
  <div class="pull">
    <SwitchList
      v-if="analysis === undefined && pulls.length > 1"
      band
      :prev-label="t('pull.first')"
      :next-label="t('pull.last')"
      :has-prev="index > 0"
      :has-next="index < pulls.length - 1"
      @prev="open(index - 1)"
      @next="open(index + 1)"
    >
      <AttemptStrip
        :attempts="attempts"
        :current="index"
        :label="t('fights.attemptsOf', { fight: fightTitle })"
        size="band"
        @pick="open"
      />
    </SwitchList>
    <PersonView
      v-if="analysis"
      ref="personView"
      v-model:range="range"
      :analysis="analysis"
      :order-by="orderBy"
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
    </PersonView>
    <template v-else>
      <header class="head">
        <ProgressRing
          v-if="current.outcome === 'clear'"
          :value="1"
          :label="t('groups.clear')"
          size="l"
          tone="good"
          ><span class="ring-text"
            ><b>✓</b><small>{{ t("groups.clear") }}</small></span
          ></ProgressRing
        >
        <ProgressRing
          v-else-if="left !== undefined"
          :value="left"
          :label="t('pull.bossHp')"
          :value-text="remaining(left)"
          size="l"
          tone="bad"
        >
          <span class="ring-text"
            ><b>{{ remaining(left) }}</b
            ><small>{{ t("pull.bossHpShort") }}</small></span
          >
        </ProgressRing>
        <div class="text">
          <div class="title">
            <h1>{{ title }}</h1>
            <span v-if="current.outcome === 'clear'" class="tag good">{{
              t("groups.clear")
            }}</span>
            <span v-else-if="current.outcome === 'wipe'" class="tag bad"
              >{{ t("groups.wipe")
              }}<template v-if="phases > 1"
                >・{{ t("session.phase", { n: phases }) }}</template
              ></span
            >
            <VerifyMark v-if="support" :support="support" place="title" />
          </div>
          <p class="meta">
            <span class="day">{{ meta.day }}{{ t("dotSep") }}</span>{{
              meta.times
            }}<span v-if="meta.standing" class="standing"
              ><span class="sep">{{ t("dotSep") }}</span>{{
                meta.standing
              }}</span
            >
          </p>
        </div>
        <div class="cards">
          <SummaryCard
            :label="t('pull.teamDpsLabel')"
            :value="number(mine.dps)"
            :series="summaries.map((s) => s.dps)"
            :current="here"
            better="high"
            scale="spread"
          />
          <SummaryCard
            :label="t('members.deaths')"
            :value="String(mine.deaths)"
            :series="summaries.map((s) => s.deaths)"
            :current="here"
            better="low"
            :tone="mine.deaths ? 'bad' : 'text'"
          />
          <SummaryCard
            :label="t('summary.bare')"
            :short-label="t('summary.bareShort')"
            :value="mine.raidwides ? String(mine.bare) : '—'"
            :unit="
              mine.raidwides
                ? t('summary.bareUnit', { all: mine.raidwides })
                : t('summary.noRaidwides')
            "
            :lead="
              mine.bareShare === undefined ? undefined : percent(mine.bareShare)
            "
            :series="summaries.map((s) => s.bareShare)"
            :current="here"
            better="low"
          />
        </div>
      </header>
      <TeamFindings
        :findings="findings"
        :pressed="pressed"
        @pick="pick"
        @raidwides="showRaidwides"
      />
      <PullTimeline
        ref="timeline"
        v-model:range="range"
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
      </PullTimeline>
      <ContentCard flush tag="section" :aria-label="t('pull.details')">
        <TabStrip
          v-model="tab"
          :tabs="tabs"
          :label="t('pull.details')"
          id-prefix="pull"
        >
          <template #tools>
            <SegmentedControl
              v-if="tab === 'members'"
              v-model="metric"
              :options="metrics"
              :label="t('pull.scale')"
            />
            <template v-else>
              <InfoTip :label="t('raidwide.tip')">{{
                t("raidwide.note")
              }}</InfoTip>
              <InfoTip v-if="phases > 1" :label="t('events.phasesTip')">{{
                t("events.phases")
              }}</InfoTip>
            </template>
          </template>
        </TabStrip>
        <div
          :id="`pull-panel-${tab}`"
          role="tabpanel"
          :aria-labelledby="`pull-tab-${tab}`"
        >
          <template v-if="tab === 'members'">
            <MembersTable
              :metric="metric"
              :range="range"
              :checks="checks"
              :show-buffs="showBuffs"
              :split-ids="splitIds"
            />
            <div
              v-if="metric === 'dps' && current.mergedBuffs.length"
              class="buff-switches"
            >
              <ToggleSwitch v-model="showBuffs" :label="t('members.buffs')" />
              <ToggleSwitch
                v-if="showBuffs && canSplit"
                v-model="splitIds"
                :label="t('members.splitIds')"
              />
            </div>
          </template>
          <div v-else class="padded">
            <FilterChips
              v-model="filters"
              :options="filterOptions"
              :label="t('events.filter')"
            />
            <EventList :filters="filters" :range="range" />
          </div>
        </div>
      </ContentCard>
    </template>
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
  grid-template-columns: minmax(0, 1fr);
  gap: 24px;
  min-width: 0;
}
/* The attempts run across the top in their own band. */
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px 24px;
}
.head :deep(.ring) {
  flex: none;
}
.ring-text {
  display: grid;
  justify-items: center;
  line-height: 1.15;
}
.ring-text b {
  font-size: 18px;
}
.ring-text small {
  color: var(--muted);
  font-size: 11px;
  font-weight: 500;
}
.text {
  display: grid;
  gap: 6px;
  flex: 1 1 240px;
  min-width: 0;
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
}
h1 {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
}
.meta {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
/* The cards keep the board's width and sit together at the right. */
.cards {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  min-width: 0;
}
.cards > * {
  width: 180px;
}
/* Narrow: the three cards side by side in three equal columns, each in its short form. */
@media (width < 560px) {
  .cards {
    display: grid;
    flex-basis: 100%;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
  }
  .cards > * {
    width: auto;
    min-width: 0;
  }
  .day {
    display: none;
  }
  .standing {
    display: block;
  }
  .standing .sep {
    display: none;
  }
}
.buff-switches {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  padding: 4px 16px 12px;
}
.padded {
  display: grid;
  gap: 8px;
  padding: 12px 16px;
}
</style>
