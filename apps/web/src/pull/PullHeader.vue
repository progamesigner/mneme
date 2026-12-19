<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { FileWindow } from "../report";
import { windowPhases } from "../timeline";
import type { FightTrend } from "../trends";
import ProgressRing from "../ui/ProgressRing.vue";

// The pull's title (boss and pull number), result tags, a meta line and the way to the pulls before and after.
const props = defineProps<{
  window: FileWindow;
  fight: FightTrend<FileWindow> | undefined;
}>();
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { number, remaining, duration, startWhen } = useFormat();
const index = computed(
  () =>
    props.fight?.pulls.findIndex((p) => p.window.key === props.window.key) ??
    -1,
);
const pull = computed(() => props.fight?.pulls[index.value]);
const prev = computed(() => props.fight?.pulls[index.value - 1]);
const next = computed(() => props.fight?.pulls[index.value + 1]);
const left = computed(() =>
  props.window.progress
    ? props.window.progress.hp / props.window.progress.maxHp
    : undefined,
);
const phases = computed(() => windowPhases(props.window).length);
const best = computed(
  () =>
    props.window.outcome === "wipe" &&
    (props.fight?.pulls.length ?? 0) > 1 &&
    props.fight?.bestWipe === left.value,
);
const title = computed(() => {
  const boss =
    props.window.progress?.name ||
    props.window.zone?.name ||
    t("groups.unknownZone");
  return pull.value ? t("pull.title", { boss, n: pull.value.number }) : boss;
});
const meta = computed(() => [
  { key: "at", value: startWhen(props.window.startMs) },
  { key: "time", value: duration(props.window.durationMs) },
  {
    key: "dps",
    label: t("pull.teamDpsLabel"),
    value: number(props.window.dps),
  },
  {
    key: "deaths",
    label: t("members.deaths"),
    value: String(props.window.deaths.filter((d) => !d.afterEnd).length),
  },
  {
    key: "raid",
    label: t("pull.raidwides"),
    value: String(props.window.raidwides.length),
  },
]);
</script>

<template>
  <header class="head">
    <ProgressRing
      v-if="window.outcome === 'clear'"
      :value="1"
      :label="t('groups.clear')"
      :size="64"
      :thickness="3"
      tone="good"
      >✓</ProgressRing
    >
    <ProgressRing
      v-else-if="left !== undefined"
      :value="left"
      :label="t('pull.bossHp')"
      :value-text="remaining(left)"
      :size="64"
      :thickness="3"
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
        <span v-if="window.outcome === 'clear'" class="tag good">{{
          t("groups.clear")
        }}</span>
        <span v-else-if="window.outcome === 'wipe'" class="tag bad"
          >{{ t("groups.wipe")
          }}<template v-if="phases > 1"
            >・{{ t("session.phase", { n: phases }) }}</template
          ></span
        >
        <span v-if="best" class="best">{{ t("pull.best") }}</span>
      </div>
      <ul class="meta">
        <li v-for="m in meta" :key="m.key">
          <span v-if="m.label" class="k">{{ m.label }}</span
          ><b>{{ m.value }}</b>
        </li>
      </ul>
    </div>
    <nav
      v-if="fight && fight.pulls.length > 1"
      class="step"
      :aria-label="t('nav.pull')"
    >
      <button
        type="button"
        class="btn small"
        :disabled="!prev"
        @click="prev && emit('select', prev.window.key)"
      >
        ‹ {{ prev ? t("session.pull", { n: prev.number }) : t("pull.first") }}
      </button>
      <button
        type="button"
        class="btn small"
        :disabled="!next"
        @click="next && emit('select', next.window.key)"
      >
        {{ next ? t("session.pull", { n: next.number }) : t("pull.last") }} ›
      </button>
    </nav>
  </header>
</template>

<style scoped>
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 20px;
}
.ring-text {
  display: grid;
  justify-items: center;
  line-height: 1.1;
}
.ring-text b {
  font-size: 13px;
}
.ring-text small {
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
}
.text {
  display: grid;
  gap: 6px;
  flex: 1 1 320px;
  min-width: 0;
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
h1 {
  font-size: 28px;
  font-weight: 700;
  line-height: 1.2;
}
.best {
  color: var(--muted);
  font-size: 13px;
}
.meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 20px;
  margin: 0;
  padding: 0;
  list-style: none;
  color: var(--muted);
  font-size: 13px;
}
.k {
  margin-inline-end: 4px;
}
.meta b {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.step {
  display: flex;
  gap: 8px;
}
</style>
