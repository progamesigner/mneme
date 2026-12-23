<script setup lang="ts">
import { computed, inject } from "vue";
import { useI18n } from "vue-i18n";
import { PICK_LOGS } from "../stale";
import InfoTip from "./InfoTip.vue";

// Marks a report computed by an older analysis version (v): a small warning icon on home rows, the "Analysis vN"
// tag elsewhere. Both open the same tip on how to update it, with a file chooser that reads logs as the home page does.
const props = defineProps<{ v: number; look: "icon" | "tag" }>();
const { t } = useI18n();
const pickLogs = inject(PICK_LOGS, () => undefined);
const label = computed(() =>
  props.look === "icon"
    ? t("stale.tipLabel")
    : `${t("stale.mark", { v: props.v })}${t("dotSep")}${t("stale.tipLabel")}`,
);
const pick = (event: Event) => {
  const input = event.target as HTMLInputElement;
  pickLogs(input.files);
  input.value = "";
};
</script>

<template>
  <span class="stale-tip" :class="`as-${look}`">
    <InfoTip :label="label">
      <template #trigger>
        <svg v-if="look === 'icon'" viewBox="0 0 20 20" aria-hidden="true">
          <path d="M16 10a6 6 0 1 1-2-4.5M16 3.5V7h-3.5" />
        </svg>
        <span v-else class="tag warn">{{ t("stale.mark", { v }) }}</span>
      </template>
      <strong class="title">{{ t("stale.tipTitle", { v }) }}</strong>
      <span class="para">{{ t("stale.tipBody") }}</span>
      <span class="para">{{ t("stale.tipHow") }}</span>
      <label class="btn primary choose">
        {{ t("stale.pick") }}
        <input type="file" accept=".log,.txt" multiple @change="pick">
      </label>
    </InfoTip>
  </span>
</template>

<style scoped>
/* Above a row's stretched link, so pressing the mark never opens the report. */
.stale-tip {
  position: relative;
  z-index: 1;
  display: inline-flex;
  align-items: center;
  flex: none;
}
/* As tall as the text beside it, so a version reads at the same height with or without the mark;
   the button keeps its full hit area around it. */
.as-icon,
.as-icon :deep(.custom) {
  height: 1lh;
  min-height: 0;
}
.as-icon svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: var(--warn);
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.tag {
  border-color: color-mix(in srgb, currentColor 50%, var(--panel));
  font-weight: 400;
  white-space: nowrap;
}
.title {
  display: block;
  margin-bottom: 4px;
}
.para {
  display: block;
  margin-bottom: 6px;
}
.choose {
  position: relative;
  min-height: var(--hit);
  margin-top: 4px;
}
.choose:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
/* Specific enough to win over a host's own rules for inputs in its rows. */
.stale-tip .choose input {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}
</style>
