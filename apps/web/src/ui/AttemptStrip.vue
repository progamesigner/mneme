<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";

// The attempts of a fight as bars from the left: the closer to a kill, the higher; a clear is full and green.
// Above each, the boss's HP left in whole percents (exact in its name), bold on the closest wipe; below, which
// attempt. On a narrow strip only the first, the shown and the last keep their words. A bar opens its attempt.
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
// A wipe that rounds to 0% still is not a clear.
const whole = (share: number) => {
  const p = Math.round(share * 100);
  return p === 0 && share > 0 ? "<1%" : `${p}%`;
};
const bars = computed(() => {
  const wipes = props.attempts.flatMap((a) =>
    !a.clear && a.remaining !== undefined ? [a.remaining] : [],
  );
  const closest = wipes.length ? Math.min(...wipes) : undefined;
  let marked = false;
  return props.attempts.map((a, i) => {
    const name = t("session.pull", { n: a.number });
    const known = a.remaining !== undefined;
    const isClosest = !a.clear && known && a.remaining === closest && !marked;
    if (isClosest) marked = true;
    return {
      top: a.clear
        ? t("groups.clear")
        : known
          ? t("ui.left", { p: whole(a.remaining as number) })
          : "—",
      name,
      aria: a.clear
        ? t("ui.attempt", { pull: name, state: t("groups.clear") })
        : known
          ? t("ui.attempt", {
              pull: name,
              state: t("ui.left", { p: remaining(a.remaining as number) }),
            })
          : t("ui.attemptUnknown", { pull: name }),
      height: a.clear || !known ? 1 : Math.max(0.08, 1 - (a.remaining ?? 1)),
      tone: a.clear ? "clear" : known ? "wipe" : "unknown",
      closest: isClosest,
      key: i === 0 || i === props.attempts.length - 1 || i === props.current,
    };
  });
});
</script>

<template>
  <ol class="attempts" :aria-label="label">
    <li v-for="(b, i) in bars" :key="i" :class="{ key: b.key }">
      <button
        type="button"
        class="attempt"
        :class="[b.tone, { on: i === current, closest: b.closest }]"
        :aria-label="b.aria"
        :aria-current="i === current ? 'true' : undefined"
        @click="emit('pick', i)"
      >
        <span class="room" aria-hidden="true">
          <span class="top">{{ b.top }}</span>
          <span class="bar" :style="{ height: `${b.height * 100}px` }"></span>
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
  gap: 6px;
  margin: 0;
  padding: 0;
  overflow-x: auto;
  list-style: none;
}
li {
  flex: 1 1 0;
  min-width: 24px;
  max-width: 56px;
}
.attempt {
  display: grid;
  grid-template-rows: auto auto;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: none;
  color: var(--muted);
  font-size: var(--fs-label);
  white-space: nowrap;
}
/* The bars stand on one line; each label rides on its bar. */
.room {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: stretch;
  height: 124px;
  border-bottom: var(--bw) solid var(--line);
}
.top {
  margin-bottom: 4px;
  font-weight: 600;
  text-align: center;
}
.closest .top {
  color: var(--text);
  font-weight: 800;
}
.clear .top {
  color: var(--good);
}
.bar {
  border-radius: 4px 4px 0 0;
  background: color-mix(in srgb, var(--accent) 38%, var(--panel));
}
.clear .bar {
  background: var(--good);
}
/* Unknown HP: an empty outline, not a guessed height (a dashed one would read as an estimate). */
.unknown .bar {
  border: var(--bw) solid var(--line);
  border-bottom: 0;
  background: none;
}
.on .bar {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.attempt:hover .bar {
  filter: brightness(0.92);
}
.name {
  padding-top: 4px;
  text-align: center;
}
.on .name {
  color: var(--text);
  font-weight: 600;
}
/* Narrow: words only on the first, the shown and the last attempt; the rest keep bars and ARIA names. */
@container (max-width: 480px) {
  li:not(.key) :is(.top, .name) {
    visibility: hidden;
  }
}
</style>
