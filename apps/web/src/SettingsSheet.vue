<script setup lang="ts">
import { ref, useTemplateRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { HTML_LANG, LOCALES, type Locale, type LocaleChoice } from "./i18n";
import type { Scheme } from "./theme";
import ConfirmDialog from "./ui/ConfirmDialog.vue";
import SideSheet from "./ui/SideSheet.vue";
import ToggleSwitch from "./ui/ToggleSwitch.vue";
import { APP_VERSION } from "./version";

// Settings for this browser: language, look, and the data kept on this device. Clear all deletes the saved
// reports only; the tokens that delete shares early stay under My shares, where deleting one asks first.
const language = defineModel<LocaleChoice>("language", { required: true });
const scheme = defineModel<Scheme>("scheme", { required: true });
// On pages with players and narrow screens only: wider, the top bar has the switch.
const names = defineModel<boolean>("names", { required: true });
const props = defineProps<{
  open: boolean;
  browserLocale: Locale;
  systemDark: boolean;
  // undefined on a page opened from a share link, which keeps nothing.
  data: { reports: number; shares: number } | undefined;
  // The page shows players, so the names switch applies.
  players: boolean;
}>();
const emit = defineEmits<{ close: []; clear: [] }>();
const { t } = useI18n();
const LANGUAGE_NAMES = {
  "zh-TW": "繁體中文",
  "zh-CN": "简体中文",
  en: "English",
  ja: "日本語",
} as const;
const SCHEMES: readonly Scheme[] = [
  "system",
  "light",
  "dark",
  "retro",
  "parch",
];
const confirm = ref<InstanceType<typeof ConfirmDialog>>();
const close = useTemplateRef<HTMLButtonElement>("close");
// Clear all turns off once nothing is left, which drops its focus; the close button takes it.
watch(
  () => props.data?.reports,
  () => {
    const at = document.activeElement;
    if (
      props.open &&
      (at === document.body || (at as HTMLButtonElement)?.disabled)
    )
      close.value?.focus();
  },
  { flush: "post" },
);
// The browser's estimate of what this site keeps (reports, shares and the cached app); unknown when it gives none.
const used = ref<number>();
watch(
  () => props.open,
  async (open) => {
    if (!open) return;
    used.value = undefined;
    try {
      used.value = (await navigator.storage?.estimate?.())?.usage;
    } catch {
      used.value = undefined;
    }
  },
);
</script>

<template>
  <SideSheet :open="open" labelledby="settings-title" @close="emit('close')">
    <template #head>
      <div class="head">
        <h2 id="settings-title">{{ t("settings.open") }}</h2>
        <button
          ref="close"
          type="button"
          class="close"
          :aria-label="t('settings.close')"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>
    </template>
    <div v-if="players" class="field names">
      <ToggleSwitch v-model="names" :label="t('settings.names')" />
    </div>
    <label class="field">
      <span class="label">{{ t("settings.language") }}</span>
      <select v-model="language">
        <option value="auto">
          {{ t("settings.auto", { name: LANGUAGE_NAMES[browserLocale] }) }}
        </option>
        <option v-for="l in LOCALES" :key="l" :value="l" :lang="HTML_LANG[l]">
          {{ LANGUAGE_NAMES[l] }}
        </option>
      </select>
    </label>
    <fieldset class="field looks">
      <legend class="label">{{ t("settings.scheme") }}</legend>
      <label v-for="s in SCHEMES" :key="s" class="look" :data-look="s">
        <input v-model="scheme" type="radio" name="scheme" :value="s">
        <span class="swatch" aria-hidden="true"><i></i><i></i></span>
        {{
          s === "system"
            ? t("settings.system", {
                mode: systemDark ? t("settings.dark") : t("settings.light"),
              })
            : t(`settings.${s}`)
        }}
      </label>
    </fieldset>
    <section v-if="data" class="field data" aria-labelledby="data-title">
      <h3 id="data-title" class="label">{{ t("settings.data") }}</h3>
      <p>
        {{ t("settings.reports", { n: data.reports }, data.reports) }}・{{
          t("settings.tokens", { n: data.shares }, data.shares)
        }}
      </p>
      <p class="muted">
        {{
          used === undefined
            ? t("settings.here")
            : t("settings.size", {
                mb: Math.max(0.1, used / 1048576).toFixed(1),
              })
        }}
      </p>
      <button
        type="button"
        class="btn danger"
        :disabled="data.reports === 0"
        @click="confirm?.ask()"
      >
        {{ t("settings.clear") }}
      </button>
    </section>
    <ConfirmDialog
      ref="confirm"
      :body="
        t('settings.confirm', { n: data?.reports ?? 0 }, data?.reports ?? 0)
      "
      :confirm="t('settings.clearAll')"
      :cancel="t('saved.cancel')"
      @confirm="emit('clear')"
    />
    <template #foot>
      <p class="version muted" lang="en">{{ APP_VERSION }}</p>
    </template>
  </SideSheet>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  font-size: 18px;
}
.close {
  display: grid;
  place-items: center;
  width: var(--hit);
  height: var(--hit);
  padding: 0;
  border: var(--bw) solid var(--line);
  border-radius: 10px;
}
.field {
  display: grid;
  gap: 8px;
  margin: 0;
  padding: 0;
  border: 0;
}
.label {
  padding: 0;
  color: var(--muted);
  font-size: var(--fs-body);
  font-weight: 600;
}
select {
  min-height: var(--hit);
}
.looks {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}
.looks legend {
  margin-bottom: 8px;
}
.look {
  position: relative;
  display: grid;
  gap: 6px;
  padding: 6px;
  border: 2px solid var(--hair);
  border-radius: 10px;
  font-size: 13px;
  text-align: center;
  cursor: pointer;
}
.look:has(input:checked) {
  border-color: var(--accent);
}
.look:has(input:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.look input {
  position: absolute;
  opacity: 0;
}
/* Each look's own colors, fixed, so the choices show what they give whatever look is on. */
.swatch {
  display: grid;
  align-content: center;
  gap: 5px;
  height: 48px;
  padding: 0 8px;
  border-radius: 6px;
  background: var(--sw-bg);
}
.swatch i {
  height: 6px;
  border-radius: 3px;
  background: var(--sw-accent);
}
.swatch i + i {
  width: 80%;
  background: var(--sw-panel);
}
[data-look="system"] {
  --sw-bg: linear-gradient(90deg, #f3f1ea 50%, #0c111a 50%);
  --sw-accent: #0d6b7d;
  --sw-panel: #cfc8b8;
}
[data-look="light"] {
  --sw-bg: #f3f1ea;
  --sw-accent: #0d6b7d;
  --sw-panel: #ffffff;
}
[data-look="dark"] {
  --sw-bg: #0c111a;
  --sw-accent: #6cd0e3;
  --sw-panel: #131a26;
}
[data-look="retro"] {
  --sw-bg: #070b33;
  --sw-accent: #ffe16b;
  --sw-panel: #1a2989;
}
[data-look="parch"] {
  --sw-bg: #e6dbc1;
  --sw-accent: #7a2c1c;
  --sw-panel: #f3ead5;
}
.data {
  padding-top: 16px;
  border-top: 1px solid var(--hair);
}
.data p {
  margin: 0;
}
.danger {
  justify-self: start;
  min-height: var(--hit);
  border: 1.5px solid var(--bad);
  color: var(--bad);
  font-weight: 600;
}
.version {
  margin: 0;
  font-size: 13px;
}
/* The top bar shows the names switch from this width (TopBar's narrow query). */
@media (width >= 720px) {
  .names {
    display: none;
  }
}
</style>
