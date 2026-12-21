<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";

// The attempts of a fight as small bars: the closer to a kill, the higher; a clear is full and green. Each says
// how much HP the boss had left (or that it was cleared) above, and which attempt below. On a narrow strip
// only the first, the shown and the last keep their words. A bar opens its attempt.
export type Attempt = Readonly<{
  // The attempt's number in its fight (a shared log can start past 1).
  number: number;
  // The boss's HP share left at the end; undefined when the log does not show it.
  remaining: number | undefined;
  clear: boolean;
}>;
const props = defineProps<{
  attempts: readonly Attempt[];
  current?: number | undefined;
  label: string;
}>();
const emit = defineEmits<{ pick: [index: number] }>();
const { t } = useI18n();
const { remaining } = useFormat();
const bars = computed(() =>
  props.attempts.map((a, i) => {
    const top = a.clear
      ? t("groups.clear")
      : a.remaining === undefined
        ? "—"
        : t("ui.left", { p: remaining(a.remaining) });
    const name = t("session.pull", { n: a.number });
    return {
      top,
      name,
      aria:
        a.remaining === undefined && !a.clear
          ? t("ui.attemptUnknown", { pull: name })
          : t("ui.attempt", { pull: name, state: top }),
      height: a.clear ? 1 : Math.max(0.08, 1 - (a.remaining ?? 1)),
      tone: a.clear ? "clear" : a.remaining === undefined ? "unknown" : "wipe",
      key: i === 0 || i === props.attempts.length - 1 || i === props.current,
    };
  }),
);
</script>

<template>
  <ol class="attempts" :aria-label="label">
    <li v-for="(b, i) in bars" :key="i" :class="{ key: b.key }">
      <button
        type="button"
        class="attempt"
        :class="[b.tone, { on: i === current }]"
        :aria-label="b.aria"
        :aria-current="i === current ? 'true' : undefined"
        @click="emit('pick', i)"
      >
        <span class="top" aria-hidden="true">{{ b.top }}</span>
        <span class="well" aria-hidden="true">
          <span class="bar" :style="{ height: `${b.height * 100}%` }"></span>
        </span>
        <span class="name" aria-hidden="true">{{ b.name }}</span>
      </button>
    </li>
  </ol>
</template>

<style scoped>
.attempts {
  container-type: inline-size;
  display: flex;
  align-items: stretch;
  gap: 4px;
  margin: 0;
  padding: 0;
  overflow-x: auto;
  list-style: none;
}
li {
  flex: 1 0 auto;
  min-width: 36px;
}
.attempt {
  display: grid;
  grid-template-rows: auto 40px auto;
  justify-items: center;
  gap: 2px;
  width: 100%;
  min-height: var(--hit);
  padding: 4px 2px;
  border: 1px solid transparent;
  border-radius: 8px;
  color: var(--muted);
  font-size: var(--fs-label);
  white-space: nowrap;
}
.attempt:hover {
  background: var(--raise);
}
.attempt.on {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--text);
}
.top {
  font-weight: 600;
}
.clear .top {
  color: var(--good);
}
.well {
  display: flex;
  align-items: flex-end;
  width: 14px;
  height: 100%;
  border-radius: 3px;
  background: var(--hair);
}
.bar {
  width: 100%;
  border-radius: 3px;
  background: var(--muted);
}
.clear .bar {
  background: var(--good);
}
/* Unknown HP: an empty outline, not a guessed height (a dashed one would read as an estimate). */
.unknown .bar {
  background: none;
  border: 1px solid var(--line);
}
.wipe.on .bar {
  background: var(--accent);
}
/* Narrow: words only on the first, the shown and the last attempt; the rest keep bars and ARIA names. */
@container (max-width: 480px) {
  li:not(.key) :is(.top, .name) {
    visibility: hidden;
  }
}
</style>
