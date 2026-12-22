<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";

// The attempts of a fight as bars from the left: the closer to a kill, the higher; a clear is full and green.
// Above each, the boss's HP left in whole percents (exact in its name), bold on the closest wipe; below, which
// attempt. On a narrow or crowded strip only the first, the shown and the last keep their words; past the width the
// strip scrolls on its own, with the shown one in view. A bar opens its attempt. --bar sets the tallest bar.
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
// Past this many attempts the words of the others would overlap, whatever the width.
const CROWDED = 12;
const list = useTemplateRef<HTMLOListElement>("list");
const reveal = () => {
  const ol = list.value;
  const li =
    props.current === undefined ? undefined : ol?.children[props.current];
  if (!ol || !(li instanceof HTMLElement)) return;
  ol.scrollLeft =
    li.offsetLeft - ol.offsetLeft - (ol.clientWidth - li.offsetWidth) / 2;
};
onMounted(reveal);
watch(() => props.current, reveal, { flush: "post" });
</script>

<template>
  <ol
    ref="list"
    class="attempts"
    :class="{ crowded: attempts.length > CROWDED }"
    :aria-label="label"
  >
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
          <span
            class="bar"
            :style="{ height: `calc(var(--bar, 100px) * ${b.height})` }"
          ></span>
        </span>
        <span class="name" aria-hidden="true">{{ b.name }}</span>
      </button>
    </li>
  </ol>
</template>

<style scoped>
.attempts {
  display: flex;
  box-sizing: border-box;
  width: max-content;
  max-width: 100%;
  align-items: stretch;
  gap: 6px;
  margin: 0;
  /* Room for the shown bar's outline inside the scroller. */
  padding: 0 4px;
  overflow-x: auto;
  list-style: none;
}
/* Fixed slots: the strip is as wide as its attempts (no wider than its box, past which it scrolls). */
li {
  flex: 0 0 56px;
}
.crowded li {
  flex-basis: 24px;
}
.attempt {
  display: grid;
  /* The bar keeps its slot's width; a key attempt's words may spill past it, centered. */
  grid-template-columns: minmax(0, 1fr);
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
  height: calc(var(--bar, 100px) + 24px);
  border-bottom: var(--bw) solid var(--line);
}
.top {
  align-self: center;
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
  justify-self: center;
  padding-top: 4px;
  text-align: center;
}
/* At the ends the words spill inward, so the scroller's edge does not cut them. */
li:first-child :is(.top, .name) {
  align-self: start;
  justify-self: start;
}
li:last-child :is(.top, .name) {
  align-self: end;
  justify-self: end;
}
.on .name {
  color: var(--text);
  font-weight: 600;
}
/* Narrow or crowded: words only on the first, the shown and the last attempt; the rest keep bars and ARIA names. */
.crowded li:not(.key) :is(.top, .name) {
  visibility: hidden;
}
/* A phone: the page width, as the strip now sizes to its attempts and cannot be a size container. */
@media (width < 560px) {
  li:not(.key) :is(.top, .name) {
    visibility: hidden;
  }
}
</style>
