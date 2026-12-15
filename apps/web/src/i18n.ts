import { shallowRef } from "vue";
import { createI18n } from "vue-i18n";
import zhTW from "./locales/zh-TW.json";
import { NAME_FILES } from "./name-files";

// zh-TW is bundled and is the fallback; the others load when first chosen. Only a chosen language is stored.
export const LOCALES = ["zh-TW", "zh-CN", "en", "ja"] as const;
export type Locale = (typeof LOCALES)[number];
export type LocaleChoice = Locale | "auto";
export const LOCALE_KEY = "locale";
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export const HTML_LANG: Record<Locale, string> = {
  "zh-TW": "zh-Hant-TW",
  "zh-CN": "zh-Hans-CN",
  en: "en",
  ja: "ja",
};

// First browser language we support; Traditional Chinese for zh-TW/HK/MO and zh-Hant, Simplified for other zh.
export function pickLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const [lang, ...rest] = tag.toLowerCase().split("-");
    if (lang === "en") return "en";
    if (lang === "ja") return "ja";
    if (lang === "zh")
      return rest.some((p) => ["tw", "hk", "mo", "hant"].includes(p))
        ? "zh-TW"
        : "zh-CN";
  }
  return "zh-TW";
}

export function readLocale(storage: Storage): LocaleChoice {
  try {
    const value = storage.getItem(LOCALE_KEY);
    return LOCALES.find((l) => l === value) ?? "auto";
  } catch {
    return "auto";
  }
}

export function storeLocale(choice: LocaleChoice, storage: Storage) {
  try {
    if (choice === "auto") storage.removeItem(LOCALE_KEY);
    else storage.setItem(LOCALE_KEY, choice);
  } catch {}
}

export type Messages = typeof zhTW;
export const i18n = createI18n<[Messages], Locale, false>({
  legacy: false,
  locale: "zh-TW",
  fallbackLocale: "zh-TW",
  // The others are set by setLocale on first use.
  messages: { "zh-TW": zhTW } as Record<Locale, Messages>,
});

const loaders: Record<
  Exclude<Locale, "zh-TW">,
  () => Promise<{ default: Messages }>
> = {
  "zh-CN": () => import("./locales/zh-CN.json"),
  en: () => import("./locales/en.json"),
  ja: () => import("./locales/ja.json"),
};

// Action id -> name in the shown language; empty until that language's file has loaded (logged names show meanwhile).
const names = shallowRef<Readonly<Record<string, string>>>({});
export const actionName = (id: number | undefined, logged: string) =>
  (id === undefined ? undefined : names.value[id]) || logged;

let loading = 0;
// Loads the language's messages and shows it; its action names follow when their file arrives.
export async function setLocale(locale: Locale) {
  const ticket = ++loading;
  if (!i18n.global.availableLocales.includes(locale))
    i18n.global.setLocaleMessage(
      locale,
      (await loaders[locale as Exclude<Locale, "zh-TW">]()).default,
    );
  if (ticket !== loading) return;
  i18n.global.locale.value = locale;
  document.documentElement.lang = HTML_LANG[locale];
  document.title = i18n.global.t("title");
  names.value = {};
  void loadNames(locale, ticket);
}

async function loadNames(locale: Locale, ticket: number) {
  try {
    const response = await fetch(
      `${import.meta.env.BASE_URL}${NAME_FILES[locale]}`,
    );
    const map = (await response.json()) as Record<string, string>;
    if (ticket === loading) names.value = map;
  } catch {}
}
