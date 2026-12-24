<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { FileWindow } from "./report";
import type { Support } from "./support";
import { standout } from "./team";
import { windowPhases } from "./timeline";
import { type FightTrend, fightName as nameOf } from "./trends";
import AttemptStrip from "./ui/AttemptStrip.vue";
import StackBar from "./ui/StackBar.vue";
import StaleMark from "./ui/StaleMark.vue";
import VerifyMark from "./ui/VerifyMark.vue";

// The fights of the logs shown: for each boss, its attempts as bars, where the wipes ended, and the attempt worth
// opening first. Fights without a boss or an outcome (a dummy, a dungeon) are listed below.
const props = defineProps<{
  fights: readonly FightTrend<FileWindow>[];
  title: string;
  idle: number;
  support: (file: number) => Support | undefined;
}>();
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { startDay, startClock, duration, number, remaining, list } = useFormat();

type Fight = FightTrend<FileWindow>;
const hasCard = (f: Fight) =>
  f.pulls.length > 1 || f.pulls.some((p) => p.window.outcome !== "unknown");
const cards = computed(() => props.fights.filter(hasCard));
const others = computed(() => props.fights.filter((f) => !hasCard(f)));

const fightName = (f: Fight) =>
  nameOf(f, props.fights, t("groups.unknownZone"), t("nameColon"));
const meta = (f: Fight) => {
  const clears = f.pulls.filter((p) => p.window.outcome === "clear").length;
  return [
    startDay(f.pulls[0]?.window.startMs ?? 0),
    t("home.pulls", { n: f.pulls.length }, f.pulls.length),
    clears ? t("home.clears", { n: clears }) : "",
    f.bestWipe === undefined
      ? ""
      : t("fights.best", { hp: remaining(f.bestWipe) }),
  ]
    .filter(Boolean)
    .join(t("dotSep"));
};
// The attempt to open first, named by why: the first clear, else the closest wipe, else the latest attempt.
const lead = (f: Fight) => {
  const s = standout(f.pulls.map((p) => p.window));
  const pull = s && f.pulls.find((p) => p.window.key === s.key);
  if (s && pull)
    return {
      pull,
      text: t(
        s.kind === "firstClear" ? "fights.firstClear" : "fights.closest",
        {
          n: pull.number,
        },
      ),
    };
  const last = f.pulls.at(-1);
  return last && { pull: last, text: t("fights.latest", { n: last.number }) };
};
const attempts = (f: Fight) =>
  f.pulls.map((p) => ({
    number: p.number,
    remaining: p.remaining,
    clear: p.window.outcome === "clear",
  }));
// Wipes by the phase they ended in (phases split at untargetable stretches), then clears.
const where = (f: Fight) => {
  const counts: number[] = [];
  for (const p of f.pulls)
    if (p.window.outcome === "wipe") {
      const phase = windowPhases(p.window).length || 1;
      counts[phase - 1] = (counts[phase - 1] ?? 0) + 1;
    }
  const parts: {
    text: string;
    value: number;
    tone: "muted" | "hold" | "good";
    pale?: boolean;
  }[] = [...counts.entries()].map(([i, n = 0]) => ({
    text: t("session.phase", { n: i + 1 }),
    value: n,
    // P1 hold, P2 muted, P3 and P4 a shade lighter of each, then again from P1.
    tone: i % 2 ? "muted" : "hold",
    pale: i % 4 > 1,
  }));
  const clears = f.pulls.filter((p) => p.window.outcome === "clear").length;
  if (clears)
    parts.push({ text: t("groups.clear"), value: clears, tone: "good" });
  return parts.filter((p) => p.value > 0);
};
const whereLabel = (f: Fight) =>
  t("fights.whereOf", {
    list: list(where(f).map((p) => `${p.text} ${p.value}`)),
  });
const files = (f: Fight) => [...new Set(f.pulls.map((p) => p.window.file))];
</script>

<template>
  <section class="fights down gap-16" aria-labelledby="fights-title">
    <h1 id="fights-title" class="visually-hidden">{{ title }}</h1>
    <article
      v-for="f in cards"
      :key="f.pulls[0]?.window.key ?? ''"
      class="card fight"
      :aria-labelledby="`fight-${f.pulls[0]?.window.key}`"
    >
      <div class="head">
        <div class="name down shrinks">
          <div class="title-line wraps shrinks">
            <span class="diamond" aria-hidden="true"></span>
            <h2 :id="`fight-${f.pulls[0]?.window.key}`">{{ fightName(f) }}</h2>
            <VerifyMark
              v-if="support(f.pulls[0]?.window.file ?? -1)"
              :support="support(f.pulls[0]?.window.file ?? -1) as Support"
              place="list"
            />
            <StaleMark v-for="file in files(f)" :key="file" :file="file" />
          </div>
          <p class="meta muted">{{ meta(f) }}</p>
        </div>
        <button
          v-if="lead(f)"
          type="button"
          class="btn primary go strong"
          @click="emit('select', lead(f)?.pull.window.key ?? '')"
        >
          {{ lead(f)?.text }} ›
        </button>
      </div>
      <div class="body">
        <AttemptStrip
          class="attempts"
          :attempts="attempts(f)"
          :label="t('fights.attemptsOf', { fight: fightName(f) })"
          @pick="emit('select', f.pulls[$event]?.window.key ?? '')"
        />
        <div
          v-if="where(f).some((p) => p.tone !== 'good')"
          class="where down gap-12"
        >
          <p class="where-head muted">{{ t("session.where") }}</p>
          <StackBar
            :segments="where(f)"
            :max="where(f).reduce((s, p) => s + p.value, 0)"
            :label="whereLabel(f)"
          />
          <p class="legend" aria-hidden="true">
            <span v-for="part in where(f)" :key="part.text"
              ><i
                class="swatch filled"
                :class="[part.tone, { pale: part.pale }]"
              ></i>{{ part.text }}
              {{ part.value }}</span
            >
          </p>
        </div>
      </div>
    </article>

    <ul
      v-if="others.length"
      class="others down gap-12"
      :aria-label="t('session.others')"
    >
      <li v-for="f in others" :key="f.pulls[0]?.window.key">
        <button
          type="button"
          class="card small other"
          @click="emit('select', f.pulls[0]?.window.key ?? '')"
        >
          <span class="other-head">
            <strong>{{ fightName(f) }}</strong>
            <small>{{ startClock(f.pulls[0]?.window.startMs ?? 0) }}</small>
          </span>
          <span class="muted">
            {{ duration(f.pulls[0]?.window.durationMs) }} ·
            {{ number(f.pulls[0]?.window.dps ?? 0) }} DPS
          </span>
        </button>
      </li>
    </ul>
    <p v-if="idle > 0" class="note">
      {{ t("session.idle", { n: idle }, idle) }}
    </p>
  </section>
</template>

<style scoped>
/* minmax(0, 1fr): a long attempt strip scrolls inside its card instead of widening the page. */
.fights {
  grid-template-columns: minmax(0, 1fr);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px 16px;
}
h2 {
  font-size: var(--fs-value);
}
.meta {
  font-size: var(--fs-body);
}
.go {
  min-height: var(--hit);
}
.body {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 16px 32px;
}
.attempts {
  flex: 999 1 520px;
  min-width: 0;
}
.where {
  flex: 1 1 260px;
}
.where-head {
  font-size: var(--fs-body);
}
.where :deep(.stack) {
  height: 14px;
  border-radius: var(--r-in);
}
.where :deep(.part + .part) {
  border-inline-start-width: 2px;
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: var(--fs-body);
}
.legend i {
  margin-inline-end: 8px;
}
.others {
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
}
.other {
  width: 100%;
  height: 100%;
  min-height: var(--hit);
  font-size: var(--fs-body);
}
.other:hover {
  border-color: var(--accent);
}
.other-head {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.other-head strong {
  font-size: var(--fs-body);
}
.other-head small {
  color: var(--muted);
}
</style>
