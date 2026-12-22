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
  }>(),
  { tone: "accent", shortLabel: undefined, unit: undefined, lead: undefined },
);
const { t } = useI18n();
const max = computed(() =>
  Math.max(0, ...props.series.filter((v) => v !== undefined)),
);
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
    <span v-if="series.length > 1" class="bars" aria-hidden="true">
      <span
        v-for="(v, i) in series"
        :key="i"
        class="bar"
        :class="{ on: i === current, [tone]: i === current }"
        :style="{
          height: `${v === undefined || max === 0 ? 0 : Math.max(8, (v / max) * 100)}%`,
        }"
      ></span>
    </span>
    <p v-if="rank" class="rank">
      <span class="long">{{ rank.long }}</span
      ><span class="short" aria-hidden="true">{{ rank.short }}</span>
    </p>
  </article>
</template>

<style scoped>
.summary {
  position: relative;
  container-type: inline-size;
  display: grid;
  gap: 4px;
  min-width: 0;
  padding: 12px 14px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--panel);
}
.label {
  color: var(--muted);
  font: 500 var(--fs-label) / 1.4 var(--font);
}
p {
  margin: 0;
}
.value {
  font: 700 var(--fs-value) / 1.2 var(--display);
  white-space: nowrap;
}
.bars {
  display: flex;
  align-items: flex-end;
  gap: 2px;
  height: 24px;
}
.bar {
  flex: 1;
  max-width: 10px;
  border-radius: 2px;
  background: var(--line);
}
.rank {
  color: var(--muted);
  font-size: var(--fs-label);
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
  background: var(--tone);
}
.bar.on.text {
  background: var(--muted);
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
