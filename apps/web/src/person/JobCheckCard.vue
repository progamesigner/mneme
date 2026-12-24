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
  <article class="card small" :class="{ on: pressed !== undefined }">
    <p class="head wraps label">
      <span class="kind toned strong" :class="tone">{{ kind }}</span>
      <span v-if="unverified" class="tag"
        >{{ t("check.unverified")
        }}<InfoTip :label="t('rotation.unverified')">{{
          t("rotation.unverifiedTip")
        }}</InfoTip></span
      >
    </p>
    <p v-if="value" class="value toned" :class="tone">
      <EstimateMark v-if="estimated">{{ value }}</EstimateMark>
      <b v-else>{{ value }}</b>
      <span v-if="target" class="target muted">{{ target }}</span>
    </p>
    <h3 class="title strong">{{ title }}</h3>
    <p v-if="missing" class="muted">{{ t("jobResult.missing") }}</p>
    <p v-else-if="next" class="next">
      <b>{{ t("check.next") }}</b>{{ next }}
    </p>
    <p v-if="occurrences.length" class="times wraps">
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
.head {
  gap: 4px 8px;
}
.value {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: var(--fs-value);
  font-weight: 700;
}
.target {
  font-size: var(--fs-body);
  font-weight: 400;
}
.title {
  font-size: var(--fs-body);
  line-height: 1.45;
}
.next b {
  color: var(--muted);
  font-weight: 400;
}
</style>
