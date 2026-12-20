<script setup lang="ts">
import { onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import { copyText } from "../clipboard";

// A button that copies text, with the result beside it in a status region that screen readers announce.
const props = defineProps<{ text: string; label?: string }>();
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
    <button type="button" class="btn small" :aria-label="label" @click="copy">
      {{ result === "copied" ? `✓ ${t("share.copied")}` : t("share.copy") }}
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
  gap: 6px;
}
/* After a copy the button says so, and the status text is for screen readers only; a failure shows to everyone. */
.result:not(:empty) {
  color: var(--muted);
  font-size: 12px;
}
</style>
