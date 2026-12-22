<script lang="ts">
// The narrowest bar, and the bar width under which the HP words no longer fit (the widest is in the CSS).
const SIZES = {
  card: { min: 22, words: 40 },
  band: { min: 22, words: 36 },
};
// The gap bars close up to before the strip scrolls.
const TIGHT = 3;
// For n bars in a strip room wide (0: not measured yet) and their usual gap: whether they close up to TIGHT,
// whether they must scroll even so, and whether only key bars keep words.
export function stripFit(
  room: number,
  gap: number,
  n: number,
  size: "card" | "band",
) {
  const s = SIZES[size];
  const width = (g: number) => (n ? (room - g * (n - 1)) / n : s.min);
  const tight = room > 0 && gap > TIGHT && width(gap) < s.min;
  const w = width(tight ? TIGHT : gap);
  return {
    scrolls: room > 0 && w < s.min,
    crowded: room > 0 && w < s.words,
    tight,
  };
}
</script>

<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";

// The attempts of a fight as bars: the closer to a kill, the taller; a clear is full and green. Above each, the boss's
// HP left in whole percents (exact in its name); below, its number. Every label sits centered on its bar. The bars
// share the width, each between a narrowest and a widest size; past what fits the strip scrolls, the shown one in
// view. When bars get narrower than their words, only the first, the shown and the last keep them.
// size "card" is the fights page; "band" the strip across the top of a pull, where the shown one is named in full.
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
  size?: "card" | "band";
}>();
const emit = defineEmits<{ pick: [index: number] }>();
const { t } = useI18n();
const { remaining } = useFormat();
// A wipe that rounds to 0% still is not a clear.
const whole = (share: number) => {
  const p = Math.round(share * 100);
  return p === 0 && share > 0 ? "<1%" : `${p}%`;
};
const band = computed(() => props.size === "band");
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
    const shown = i === props.current;
    return {
      top: a.clear
        ? t("groups.clear")
        : known
          ? t("ui.left", { p: whole(a.remaining as number) })
          : "—",
      bottom: band.value && shown ? name : String(a.number),
      aria: a.clear
        ? t("ui.attempt", { pull: name, state: t("groups.clear") })
        : known
          ? t("ui.attempt", {
              pull: name,
              state: t("ui.left", { p: remaining(a.remaining as number) }),
            })
          : t("ui.attemptUnknown", { pull: name }),
      // Percent of the tallest bar; a wipe at full HP still shows a sliver.
      height:
        a.clear || !known
          ? 100
          : Math.max(8, Math.round((1 - (a.remaining as number)) * 100)),
      tone: a.clear ? "clear" : known ? "wipe" : "unknown",
      closest: isClosest,
      key: i === 0 || i === props.attempts.length - 1 || shown,
    };
  });
});

const list = useTemplateRef<HTMLOListElement>("list");
const room = ref(0);
const gap = ref(6);
const fit = computed(() =>
  stripFit(room.value, gap.value, props.attempts.length, props.size ?? "card"),
);
const reveal = () => {
  const ol = list.value;
  const li =
    props.current === undefined ? undefined : ol?.children[props.current];
  if (!ol || !(li instanceof HTMLElement) || !fit.value.scrolls) return;
  ol.scrollLeft =
    li.offsetLeft - ol.offsetLeft - (ol.clientWidth - li.offsetWidth) / 2;
};
// Which ends have bars scrolled out of view, to fade that side.
const more = ref({ start: false, end: false });
const edges = () => {
  const ol = list.value;
  if (!ol || !fit.value.scrolls) {
    more.value = { start: false, end: false };
    return;
  }
  const left = Math.abs(ol.scrollLeft);
  more.value = {
    start: left > 1,
    end: left + ol.clientWidth < ol.scrollWidth - 1,
  };
};
let observer: ResizeObserver | undefined;
onMounted(() => {
  const ol = list.value;
  if (!ol) return;
  const measure = () => {
    const style = getComputedStyle(ol);
    gap.value = Number.parseFloat(style.getPropertyValue("--gap")) || 0;
    room.value = ol.clientWidth;
  };
  observer = new ResizeObserver(measure);
  observer.observe(ol);
  measure();
});
onBeforeUnmount(() => observer?.disconnect());
watch(
  [() => props.current, () => fit.value.scrolls],
  () => {
    reveal();
    edges();
  },
  { flush: "post" },
);
</script>

<template>
  <ol
    ref="list"
    class="attempts"
    :class="[
      size ?? 'card',
      {
        scrolls: fit.scrolls,
        crowded: fit.crowded,
        tight: fit.tight,
        'more-start': more.start,
        'more-end': more.end,
      },
    ]"
    :aria-label="label"
    @scroll.passive="edges"
  >
    <li
      v-for="(b, i) in bars"
      :key="i"
      :class="[b.tone, { key: b.key, on: i === current, closest: b.closest }]"
    >
      <button
        type="button"
        class="attempt"
        :aria-label="b.aria"
        :aria-current="i === current ? 'true' : undefined"
        @click="emit('pick', i)"
      >
        <span class="top" aria-hidden="true">{{ b.top }}</span>
        <span
          class="bar"
          aria-hidden="true"
          :style="{ height: `calc(var(--tall) * ${b.height / 100})` }"
        ></span>
        <span class="bottom" aria-hidden="true">{{ b.bottom }}</span>
      </button>
    </li>
  </ol>
</template>

<style scoped>
.attempts {
  --tall: 100px;
  --words: 12px;
  --line-h: 20px;
  --gap: 6px;
  display: flex;
  flex: 1;
  min-width: 0;
  gap: var(--gap);
  margin: 0;
  padding: 0;
  list-style: none;
  /* The bars stand on one line across the whole strip, the numbers under it. */
  background:
    linear-gradient(var(--line), var(--line)) 0 calc(100% - var(--line-h)) /
    100% var(--bw) no-repeat;
}
.tight {
  gap: 3px;
}
/* Only a strip too long for its box clips and scrolls; the padding keeps the end words whole. Its scrollbar is
   hidden (keys, touch and the arrows still scroll it); a side with more bars fades out instead. */
.scrolls {
  --fade-start: 0px;
  --fade-end: 0px;
  padding-inline: 16px;
  overflow-x: auto;
  scrollbar-width: none;
  background-size: calc(100% - 32px) var(--bw);
  background-position-x: 16px;
  mask-image: linear-gradient(
    to right,
    transparent,
    #000 var(--fade-start),
    #000 calc(100% - var(--fade-end)),
    transparent
  );
}
.scrolls::-webkit-scrollbar {
  display: none;
}
.more-start {
  --fade-start: 32px;
}
.more-end {
  --fade-end: 32px;
}
li {
  display: flex;
  flex: 1 1 0;
  min-width: 22px;
  max-width: 56px;
}
.band li {
  max-width: 120px;
}
.attempt {
  display: flex;
  flex-direction: column;
  justify-content: flex-end;
  align-items: center;
  width: 100%;
  min-width: 0;
  padding: 0;
  border: 0;
  background: none;
  color: var(--muted);
  font-size: var(--words);
  white-space: nowrap;
}
.top,
.bottom {
  line-height: 1.4;
  text-align: center;
}
.top {
  margin-bottom: 4px;
}
.bottom {
  display: flex;
  align-items: flex-end;
  justify-content: center;
  height: var(--line-h);
}
.bar {
  align-self: stretch;
  border-radius: 4px 4px 0 0;
  background: color-mix(in srgb, var(--accent) 40%, var(--panel));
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
  background: var(--accent);
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
.attempt:hover .bar {
  filter: brightness(0.92);
}
.band .top {
  margin-bottom: 3px;
}
/* The fights page: the HP words in bold, the closest wipe darker, a clear in green. */
.card .top {
  font-weight: 600;
}
.card .closest .top {
  color: var(--text);
}
.card .clear .top {
  color: var(--good);
}
/* The band across a pull: smaller words, the shown attempt named in bold. */
.band {
  height: 84px;
  --tall: 44px;
  --words: 11px;
  --line-h: 17px;
  align-self: stretch;
  align-items: stretch;
  background: none;
}
.band .on :is(.top, .bottom) {
  color: var(--text);
  font-weight: 700;
}
.crowded li:not(.key) :is(.top, .bottom) {
  visibility: hidden;
}
@media (width < 720px) {
  .band {
    height: 70px;
    --tall: 40px;
    --words: 10px;
    --line-h: 15px;
    --gap: 3px;
  }
}
</style>
