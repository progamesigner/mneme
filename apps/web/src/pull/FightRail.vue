<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { FileWindow } from "../report";
import type { FightTrend } from "../trends";
import StaleMark from "../ui/StaleMark.vue";

// Every fight and its pulls, so the page has the same frame with one pull or many; the shown pull is marked.
defineProps<{
  fights: readonly FightTrend<FileWindow>[];
  current: string;
}>();
const emit = defineEmits<{ select: [key: string] }>();
const { t } = useI18n();
const { remaining } = useFormat();
type Pull = FightTrend<FileWindow>["pulls"][number];
const name = (f: FightTrend<FileWindow>) =>
  f.target || f.zone?.name || t("groups.unknownZone");
const sub = (f: FightTrend<FileWindow>) => {
  const clears = f.pulls.filter((p) => p.window.outcome === "clear").length;
  return [
    t("session.pullCount", { n: f.pulls.length }, f.pulls.length),
    clears ? t("pull.clearCount", { n: clears }) : "",
  ]
    .filter(Boolean)
    .join("・");
};
const result = (p: Pull) =>
  p.window.outcome === "clear"
    ? t("groups.clear")
    : p.window.outcome === "wipe"
      ? remaining(p.remaining)
      : "—";
</script>

<template>
  <nav class="rail" :aria-label="t('pull.rail')">
    <section v-for="f in fights" :key="f.pulls[0]?.window.key">
      <h2>
        <span>{{ name(f) }}</span>
        <small>{{ sub(f) }}</small>
      </h2>
      <ul>
        <li v-for="p in f.pulls" :key="p.window.key">
          <button
            type="button"
            :aria-current="p.window.key === current ? 'page' : undefined"
            @click="emit('select', p.window.key)"
          >
            <span class="n">{{ t("session.pull", { n: p.number }) }}</span>
            <span class="hp" aria-hidden="true"
              ><span
                :class="p.window.outcome"
                :style="{
                  width: `${p.window.outcome === 'clear' ? 100 : (1 - p.remaining) * 100}%`,
                }"
              ></span></span
            >
            <span class="r" :class="p.window.outcome">{{ result(p) }}</span>
            <StaleMark :file="p.window.file" />
          </button>
        </li>
      </ul>
    </section>
  </nav>
</template>

<style scoped>
.rail {
  display: grid;
  align-content: start;
  gap: 20px;
}
section {
  display: grid;
  gap: 6px;
}
h2 {
  display: grid;
  gap: 2px;
  padding: 0 8px;
  font: 600 13px var(--font);
}
h2 small {
  color: var(--muted);
  font-size: 12px;
  font-weight: 400;
}
ul {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
button {
  display: grid;
  grid-template-columns: 4.5em minmax(0, 1fr) 3.5em;
  align-items: center;
  gap: 8px;
  width: 100%;
  min-height: 32px;
  padding: 0 8px;
  border-radius: 6px;
  font-size: 13px;
  text-align: start;
}
/* The older-analysis mark takes its own line under the pull. */
button .stale {
  grid-column: 1 / -1;
  justify-self: start;
  margin: 0 0 4px;
}
button:hover {
  background: var(--raise);
}
button[aria-current="page"] {
  background: var(--soft);
  font-weight: 600;
}
.hp {
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--hair);
}
.hp span {
  display: block;
  height: 100%;
  background: var(--muted);
}
.hp .wipe {
  background: var(--accent);
}
.hp .clear {
  background: var(--good);
}
.r {
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: end;
}
.r.clear {
  color: var(--good);
  font-weight: 600;
}
</style>
