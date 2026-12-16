<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { HTML_LANG, LOCALES, type Locale, type LocaleChoice } from "./i18n";
import type { Scheme } from "./theme";
import BrandMark from "./ui/BrandMark.vue";

// The bar on every page: brand (home), where you are (the slot), then the page settings at the end.
const scheme = defineModel<Scheme>("scheme", { required: true });
const language = defineModel<LocaleChoice>("language", { required: true });
const showNames = defineModel<boolean>("showNames", { required: true });
defineProps<{ browserLocale: Locale; systemDark: boolean; home: boolean }>();
const emit = defineEmits<{ home: [] }>();
const { t } = useI18n();
const LANGUAGE_NAMES = {
  "zh-TW": "繁體中文",
  "zh-CN": "简体中文",
  en: "English",
  ja: "日本語",
} as const;
// Narrow screens keep the settings in a popover behind one button; the same element is inline when wide.
const narrow = matchMedia("(width < 720px)");
const compact = ref(narrow.matches);
const panel = ref<HTMLElement>();
const sync = () => {
  compact.value = narrow.matches;
  const el = panel.value;
  if (!el) return;
  if (compact.value) el.setAttribute("popover", "auto");
  else el.removeAttribute("popover");
};
onMounted(() => {
  sync();
  narrow.addEventListener("change", sync);
});
onBeforeUnmount(() => narrow.removeEventListener("change", sync));
</script>

<template>
  <header class="bar">
    <button
      v-if="home"
      type="button"
      class="home"
      :aria-label="t('nav.home')"
      @click="emit('home')"
    >
      <BrandMark />
    </button>
    <span v-else class="home"><BrandMark /></span>
    <slot />
    <div class="end">
      <slot name="end" />
      <button
        v-if="compact"
        type="button"
        class="btn small"
        popovertarget="settings"
        aria-controls="settings"
      >
        {{ t("settings.open") }}
      </button>
    </div>
    <div id="settings" ref="panel" class="settings">
      <label class="switch">
        <input
          v-model="showNames"
          type="checkbox"
          switch
          role="switch"
          :aria-checked="showNames"
        >
        {{ t("settings.names") }}
      </label>
      <label>
        {{ t("settings.language") }}
        <select v-model="language">
          <option value="auto">
            {{ t("settings.auto", { name: LANGUAGE_NAMES[browserLocale] }) }}
          </option>
          <option v-for="l in LOCALES" :key="l" :value="l" :lang="HTML_LANG[l]">
            {{ LANGUAGE_NAMES[l] }}
          </option>
        </select>
      </label>
      <label>
        {{ t("settings.scheme") }}
        <select v-model="scheme">
          <option value="system">
            {{
              t("settings.system", {
                mode: systemDark ? t("settings.dark") : t("settings.light"),
              })
            }}
          </option>
          <option value="light">{{ t("settings.light") }}</option>
          <option value="dark">{{ t("settings.dark") }}</option>
          <option value="retro">{{ t("settings.retro") }}</option>
          <option value="parch">{{ t("settings.parch") }}</option>
        </select>
      </label>
    </div>
  </header>
</template>

<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  min-height: 56px;
  box-sizing: border-box;
  padding: 8px clamp(12px, 3vw, 24px);
  background: var(--panel);
  border-bottom: var(--bw) solid var(--line);
}
/* On narrow or short screens (a phone on its side) the bar would cover too much, so it scrolls away. */
@media (width < 720px), (height < 500px) {
  .bar {
    position: static;
  }
}
.home {
  display: inline-flex;
  align-items: center;
  min-height: 36px;
  margin-inline-end: 8px;
}
.end {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}
.settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  color: var(--muted);
  font-size: 13px;
}
.settings label:not(.switch) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
}
/* The popover form: a panel under the bar's end, one setting per row. */
.settings[popover] {
  position: fixed;
  inset: auto;
  inset-block-start: 64px;
  inset-inline-end: 12px;
  inline-size: min(320px, calc(100dvw - 24px));
  box-sizing: border-box;
  flex-direction: column;
  align-items: stretch;
  margin: 0;
  padding: 16px;
  border: var(--bw) solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  color: var(--text);
  box-shadow: var(--shadow, 0 8px 24px rgb(0 0 0 / 0.18));
}
.settings[popover]:not(:popover-open) {
  display: none;
}
.settings[popover] label:not(.switch) {
  justify-content: space-between;
}
</style>
