<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { HTML_LANG, LOCALES, type Locale, type LocaleChoice } from "./i18n";
import type { Scheme } from "./theme";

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
      class="logo"
      :aria-label="t('nav.home')"
      @click="emit('home')"
    >
      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22">
        <path d="M12 1 19 9 12 23 5 9Z" class="crystal" />
        <path d="M5 9h14M12 1v22" class="facet" />
      </svg>
      Mneme
    </button>
    <span v-else class="logo">
      <svg aria-hidden="true" viewBox="0 0 24 24" width="22" height="22">
        <path d="M12 1 19 9 12 23 5 9Z" class="crystal" />
        <path d="M5 9h14M12 1v22" class="facet" />
      </svg>
      Mneme
    </span>
    <slot />
    <div class="settings">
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
  gap: 8px 16px;
  padding: 10px clamp(12px, 3vw, 28px);
  background: var(--panel);
  border-bottom: var(--bw) solid var(--line);
}
/* On narrow screens the wrapped bar would cover too much, so it scrolls away with the page. */
@media (width < 720px) {
  .bar {
    position: static;
  }
}
.logo {
  min-height: 32px;
  padding: 0;
  border: 0;
  background: none;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font: 700 18px var(--logo);
  letter-spacing: 0.04em;
  color: var(--text);
}
.crystal {
  fill: var(--soft);
  stroke: var(--accent);
  stroke-width: 1.5;
  stroke-linejoin: round;
}
.facet {
  fill: none;
  stroke: var(--gold);
  stroke-width: 1;
}
.settings {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 16px;
  margin-inline-start: auto;
  font-size: 13px;
  color: var(--muted);
}
.settings label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 32px;
  cursor: pointer;
}
</style>
