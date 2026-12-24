import { ref, watch } from "vue";
import {
  LOCALE_KEY,
  type LocaleChoice,
  pickLocale,
  readLocale,
  setLocale,
  storeLocale,
} from "./i18n";
import { useListeners } from "./listeners";
import { NAMES_KEY, readNames, storeNames } from "./settings";
import {
  applyScheme,
  localStore,
  readScheme,
  SCHEME_KEY,
  type Scheme,
} from "./theme";

// The settings kept in this browser, in step with its other tabs and with the system.
export function usePreferences() {
  // Character names instead of player numbers; on unless turned off, and the choice is kept.
  const showNames = ref(readNames(localStore));
  watch(showNames, (show) => storeNames(show, localStore));
  // A chosen language or the browser's; switching keeps every selection. Only a choice is stored.
  const language = ref<LocaleChoice>(readLocale(localStore));
  const browserLocale = ref(pickLocale(navigator.languages));
  watch([language, browserLocale], ([choice, browser]) => {
    storeLocale(choice, localStore);
    void setLocale(choice === "auto" ? browser : choice);
  });
  // Light, dark or the OS setting; only the page's colors change, so selections stay.
  const scheme = ref<Scheme>(readScheme(localStore));
  const darkQuery = matchMedia("(prefers-color-scheme: dark)");
  const systemDark = ref(darkQuery.matches);
  watch(scheme, (value) => {
    const meta = document.querySelector<HTMLMetaElement>(
      'meta[name="color-scheme"]',
    );
    if (meta) applyScheme(value, meta, document.documentElement, localStore);
  });
  const stored = ({ key }: StorageEvent) => {
    const changed = (own: string) => key === own || key === null;
    if (changed(SCHEME_KEY)) scheme.value = readScheme(localStore);
    if (changed(LOCALE_KEY)) language.value = readLocale(localStore);
    if (changed(NAMES_KEY)) showNames.value = readNames(localStore);
  };
  useListeners(() => [
    [window, "storage", stored],
    [
      window,
      "languagechange",
      () => {
        browserLocale.value = pickLocale(navigator.languages);
      },
    ],
    [
      darkQuery,
      "change",
      () => {
        systemDark.value = darkQuery.matches;
      },
    ],
  ]);
  return { showNames, language, browserLocale, scheme, systemDark };
}
