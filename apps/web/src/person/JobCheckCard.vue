<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import EstimateMark from "../ui/EstimateMark.vue";
import InfoTip from "../ui/InfoTip.vue";
import TimeButton from "../ui/TimeButton.vue";

// One job check that missed: its kind and tags, the value against the target, what happened, what to try next,
// and one time button per occurrence. missing replaces the advice with what the log lacks.
withDefaults(
  defineProps<{
    kind: string;
    tone?: "hold" | "buff" | undefined;
    title: string;
    value?: string | undefined;
    target?: string | undefined;
    next?: string | undefined;
    estimated?: boolean;
    unverified?: boolean;
    missing?: boolean;
    occurrences: readonly Readonly<{
      fromMs: number;
      toMs: number;
      atMs?: number;
    }>[];
    // The occurrence selected on the timeline now, if one of this card's.
    pressed?: number | undefined;
  }>(),
  { tone: "hold", estimated: false, unverified: false, missing: false },
);
const emit = defineEmits<{ pick: [index: number] }>();
const { t } = useI18n();
// Past this many times the rest wait behind one button, so a frequent mistake does not fill the page.
const SHOWN = 6;
const all = ref(false);
</script>

<template>
  <article class="check" :class="{ on: pressed !== undefined }">
    <p class="head">
      <span class="kind" :class="tone">{{ kind }}</span>
      <span v-if="unverified" class="tag"
        >{{ t("check.unverified")
        }}<InfoTip :label="t('rotation.unverified')">{{
          t("rotation.unverifiedTip")
        }}</InfoTip></span
      >
      <span v-if="value" class="value">
        <EstimateMark v-if="estimated">{{ value }}</EstimateMark>
        <b v-else>{{ value }}</b>
        <span v-if="target" class="target">{{ target }}</span>
      </span>
    </p>
    <h3 class="title">{{ title }}</h3>
    <p v-if="missing" class="muted">{{ t("jobResult.missing") }}</p>
    <p v-else-if="next" class="next">
      <b>{{ t("check.next") }}</b>{{ next }}
    </p>
    <p v-if="occurrences.length" class="times">
      <TimeButton
        v-for="(o, i) in all ? occurrences : occurrences.slice(0, SHOWN)"
        :key="i"
        :from-ms="o.atMs ?? o.fromMs"
        :to-ms="o.atMs === undefined ? o.toMs : undefined"
        :pressed="pressed === i"
        @pick="emit('pick', i)"
      />
      <button
        v-if="!all && occurrences.length > SHOWN"
        type="button"
        class="link"
        @click="all = true"
      >
        {{ t("check.moreTimes", { n: occurrences.length - SHOWN }) }}
      </button>
    </p>
  </article>
</template>

<style scoped>
.check {
  display: grid;
  align-content: start;
  gap: 6px;
  min-width: 0;
  padding: 12px 14px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
.check.on {
  border-color: var(--accent);
  box-shadow: inset 0 0 0 1px var(--accent);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin: 0;
  font-size: var(--fs-label);
}
.kind {
  font-weight: 700;
  letter-spacing: 0.04em;
}
.kind.hold {
  color: var(--hold);
}
.kind.buff {
  color: var(--buff);
}
.tag {
  display: inline-flex;
  align-items: center;
  padding: 0 0 0 8px;
  border: 1px solid var(--line);
  border-radius: 999px;
  color: var(--muted);
}
.value {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-inline-start: auto;
  font-variant-numeric: tabular-nums;
}
.value b {
  font-size: 15px;
}
.target {
  color: var(--muted);
}
.title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  line-height: 1.4;
}
.next,
.muted {
  margin: 0;
  font-size: 14px;
}
.next b {
  font-weight: 600;
}
.muted {
  color: var(--muted);
}
.times {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 8px;
  margin: 2px 0 0;
}
</style>
