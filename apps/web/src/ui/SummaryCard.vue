<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

// One headline number of an attempt, with the same number for every attempt as small bars (this one colored)
// and where it ranks among them: "2nd highest of 9". better says which end is good. A rank in the worse half
// counts from the other end ("most of 9"), so a bad attempt never reads like a good one. Narrow, the card
// shows its short label and the rank without the count; lead (a share, say) goes before that short rank.
const props = withDefaults(
  defineProps<{
    label: string;
    shortLabel?: string | undefined;
    value: string;
    unit?: string | undefined;
    lead?: string | undefined;
    series: readonly (number | undefined)[];
    current: number;
    better: "high" | "low";
    tone?: "accent" | "good" | "bad" | "hold" | "text";
    // spread: bars run from the lowest attempt to the highest, for amounts that differ by a few percent (DPS).
    scale?: "zero" | "spread";
  }>(),
  {
    tone: "text",
    shortLabel: undefined,
    unit: undefined,
    lead: undefined,
    scale: "zero",
  },
);
const { t } = useI18n();
const known = computed(() =>
  props.series.filter((v): v is number => v !== undefined),
);
const max = computed(() => Math.max(0, ...known.value));
const min = computed(() => Math.min(...known.value));
// Bar height in percent; a known value always shows a sliver.
const height = (v: number | undefined) => {
  if (v === undefined || max.value === 0) return 0;
  if (props.scale === "spread" && max.value > min.value)
    return 10 + ((v - min.value) / (max.value - min.value)) * 90;
  return Math.max(8, (v / max.value) * 100);
};
// Words for each end: high and low for amounts, few and many for counts of problems.
const ENDS = { high: ["High", "Low"], low: ["Few", "Many"] } as const;
const rank = computed(() => {
  const known = props.series.filter((v) => v !== undefined);
  const mine = props.series[props.current];
  if (known.length < 2 || mine === undefined) return undefined;
  if (known.every((v) => v === mine)) {
    const same = t("ui.rankSame");
    return { long: same, short: t("ui.rankSameShort") };
  }
  const better = (v: number) => (props.better === "high" ? v > mine : v < mine);
  const worse = (v: number) => v !== mine && !better(v);
  const fromBest = known.filter(better).length + 1;
  const fromWorst = known.filter(worse).length + 1;
  const tied = known.filter((v) => v === mine).length > 1;
  const [good, bad] = ENDS[props.better];
  const [end, r] = fromBest <= fromWorst ? [good, fromBest] : [bad, fromWorst];
  const words =
    r === 1
      ? t(tied ? `ui.rankTiedBest${end}` : `ui.rankBest${end}`)
      : t(tied ? `ui.rankTied${end}` : `ui.rank${end}`, { r });
  return {
    long: t("ui.rankOf", { n: known.length, rank: words }),
    short: props.lead
      ? t("ui.rankLead", { lead: props.lead, rank: words })
      : words,
  };
});
</script>

<template>
  <article class="summary">
    <h3 class="label">
      <span :class="{ long: shortLabel }">{{ label }}</span
      ><span v-if="shortLabel" class="short" aria-hidden="true">{{
        shortLabel
      }}</span>
    </h3>
    <p class="value" :class="tone">
      {{ value }}<small v-if="unit" class="unit">{{ unit }}</small>
    </p>
    <span
      v-if="series.length > 1"
      class="bars"
      :class="{ dense: series.length > 12 }"
      aria-hidden="true"
    >
      <span
        v-for="(v, i) in series"
        :key="i"
        class="bar"
        :class="{ on: i === current }"
        :style="{ height: `${height(v)}%` }"
      ></span>
    </span>
    <p v-if="rank" class="rank">
      <span class="long">{{ rank.long }}</span
      ><span class="short" aria-hidden="true">{{ rank.short }}</span>
    </p>
  </article>
</template>

<style scoped>
/* As the board: the label across the top, the number with the attempts' bars beside it (under it when narrow),
   the rank below. */
.summary {
  position: relative;
  container-type: inline-size;
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: 2px 14px;
  box-sizing: border-box;
  min-width: 150px;
  padding: 10px 14px;
  border: var(--bw) solid var(--hair);
  border-radius: 8px;
  background: var(--panel);
}
.label,
.rank {
  flex-basis: 100%;
}
.label {
  color: var(--muted);
  font: 400 12px / 1.4 var(--font);
}
p {
  margin: 0;
}
.value {
  font: 700 20px / 1.3 var(--display);
  white-space: nowrap;
}
/* Every pull keeps a bar, against the card's end edge; many pulls close up and narrow to fit. */
.bars {
  display: flex;
  flex: 1 1 0;
  align-items: flex-end;
  justify-content: flex-end;
  gap: 2px;
  min-width: 0;
  height: 20px;
  padding-bottom: 4px;
}
.bars.dense {
  gap: 0;
}
.bar {
  flex: 0 1 5px;
  min-width: 0;
  border-radius: 1px;
  background: color-mix(in srgb, var(--accent) 20%, var(--hair));
}
.rank {
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.accent {
  --tone: var(--accent);
}
.good {
  --tone: var(--good);
}
.bad {
  --tone: var(--bad);
}
.hold {
  --tone: var(--hold);
}
.text {
  --tone: var(--text);
}
.value {
  color: var(--tone, var(--text));
}
.unit {
  margin-inline-start: 2px;
  white-space: normal;
  color: var(--muted);
  font: 400 var(--fs-label) / 1 var(--font);
}
.bar.on {
  background: var(--accent);
}
.short {
  display: none;
}
/* A third of a phone: the short label and rank, and a smaller number. */
@container (width < 140px) {
  /* Still read aloud: the short words are hidden from screen readers instead. */
  .summary .long {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .summary .short {
    display: inline;
  }
  .value {
    font-size: 17px;
  }
}
</style>
