<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { copyText } from "../clipboard";

// A button that copies text, with the result beside it in a status region that screen readers announce. It is
// small unless regular, which matches it to full-size buttons beside it.
const props = defineProps<{
  text: string;
  label?: string;
  regular?: boolean;
}>();
const { t } = useI18n();
const result = ref<"" | "copied" | "failed">("");
let timer: ReturnType<typeof setTimeout> | undefined;
const copy = async () => {
  clearTimeout(timer);
  result.value = "";
  result.value = (await copyText(props.text)) ? "copied" : "failed";
  timer = setTimeout(() => {
    result.value = "";
  }, 2500);
};
onBeforeUnmount(() => clearTimeout(timer));
defineExpose({ copy });
</script>

<template>
  <span class="copy">
    <button
      type="button"
      class="btn icon"
      :class="{ small: !regular }"
      :aria-label="label ?? t('share.copy')"
      :title="label ?? t('share.copy')"
      @click="copy"
    >
      <svg v-if="result !== 'copied'" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M8 8h11v12H8zM5 16H4V4h12v1" />
      </svg>
      <svg v-else viewBox="0 0 24 24" aria-hidden="true">
        <path d="m5 12 4 4L19 6" />
      </svg>
    </button>
    <span
      class="result"
      :class="{ 'visually-hidden': result === 'copied' }"
      role="status"
      >{{
        result === "failed"
          ? t("share.copyFailed")
          : result === "copied"
            ? t("share.copied")
            : ""
      }}</span
    >
  </span>
</template>

<style scoped>
.copy {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
}
.copy .btn svg {
  width: 18px;
  height: 18px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
.result:not(:empty):not(.visually-hidden) {
  margin-inline-start: 6px;
  color: var(--muted);
  font-size: 12px;
}
</style>
