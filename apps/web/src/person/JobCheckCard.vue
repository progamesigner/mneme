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
    </p>
    <p v-if="value" class="value" :class="tone">
      <EstimateMark v-if="estimated">{{ value }}</EstimateMark>
      <b v-else>{{ value }}</b>
      <span v-if="target" class="target">{{ target }}</span>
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
/* As the board: the kind, then the number large in its tone with the target beside it, then the title. */
.check {
  display: grid;
  align-content: start;
  gap: 8px;
  min-width: 0;
  padding: 14px 16px;
  background: var(--panel);
  border: 2px solid var(--hair);
  border-radius: 12px;
}
.check.on {
  border-color: var(--accent);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  margin: 0;
  font-size: 12px;
}
.kind {
  font-weight: 600;
}
.hold {
  color: var(--hold);
}
.buff {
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
  display: flex;
  align-items: baseline;
  gap: 6px;
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.target {
  color: var(--muted);
  font-size: 13px;
  font-weight: 400;
}
.title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  line-height: 1.45;
}
.next,
.muted {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
}
.next b {
  color: var(--muted);
  font-weight: 400;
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
