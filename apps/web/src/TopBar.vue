<script setup lang="ts">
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
    <div class="settings">
      <slot name="end" />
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
/* On narrow screens the wrapped bar would cover too much, so it scrolls away with the page. */
@media (width < 720px) {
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
.settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-inline-start: auto;
  color: var(--muted);
  font-size: 13px;
}
.settings label:not(.switch) {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
}
</style>
