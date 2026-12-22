import { expect, test } from "vitest";
import { LOCALE_KEY, pickLocale, readLocale, storeLocale } from "./i18n";

const storage = (value?: string) => {
  const data = new Map(value === undefined ? [] : [[LOCALE_KEY, value]]);
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
    data,
  };
};

test("the browser languages pick the first supported one; anything else falls back to zh-TW", () => {
  expect(pickLocale(["ja-JP", "en-US"])).toBe("ja");
  expect(pickLocale(["en-GB"])).toBe("en");
  expect(pickLocale(["zh-HK"])).toBe("zh-TW");
  expect(pickLocale(["zh-Hant"])).toBe("zh-TW");
  expect(pickLocale(["zh-CN"])).toBe("zh-CN");
  expect(pickLocale(["zh-Hans-SG"])).toBe("zh-CN");
  expect(pickLocale(["zh"])).toBe("zh-CN");
  expect(pickLocale(["ko-KR", "fr"])).toBe("zh-TW");
  expect(pickLocale(["ko-KR", "en"])).toBe("en");
  expect(pickLocale([])).toBe("zh-TW");
});

test("only a chosen language is stored; auto clears it", () => {
  expect(readLocale(storage("ja"))).toBe("ja");
  expect(readLocale(storage("xx"))).toBe("auto");
  expect(readLocale(storage())).toBe("auto");
  const s = storage("en");
  storeLocale("auto", s);
  expect(s.data.has(LOCALE_KEY)).toBe(false);
  storeLocale("zh-CN", s);
  expect(s.data.get(LOCALE_KEY)).toBe("zh-CN");
  const broken = {
    getItem: () => {
      throw Error("blocked");
    },
    setItem: () => {
      throw Error("blocked");
    },
    removeItem: () => {
      throw Error("blocked");
    },
  };
  expect(readLocale(broken)).toBe("auto");
  storeLocale("en", broken);
});

const keys = (value: unknown, prefix = ""): string[] =>
  typeof value === "object" && value !== null
    ? Object.entries(value).flatMap(([k, v]) => keys(v, `${prefix}${k}.`))
    : [prefix.slice(0, -1)];

test("every language has exactly the zh-TW message keys and the same placeholders", async () => {
  const zhTW = (await import("./locales/zh-TW.json")).default;
  const flat = (m: unknown) =>
    new Map(
      keys(m).map((k) => [
        k,
        k
          .split(".")
          .reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], m),
      ]),
    );
  const base = flat(zhTW);
  const holes = (text: unknown) =>
    [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
  for (const locale of ["zh-TW", "zh-CN", "en", "ja"]) {
    const other = flat((await import(`./locales/${locale}.json`)).default);
    expect([...other.keys()].sort(), locale).toEqual([...base.keys()].sort());
    for (const [k, v] of base) {
      const text = String(other.get(k));
      // "@" starts a linked message in vue-i18n; none is meant.
      expect(text, `${locale} ${k}`).not.toContain("@");
      const forms = text.split("|");
      for (const form of forms)
        expect(
          holes(form).filter((h) => !holes(v).includes(h)),
          `${locale} ${k}`,
        ).toEqual([]);
      expect(
        [...new Set(forms.flatMap(holes))].sort(),
        `${locale} ${k}`,
      ).toEqual([...new Set(holes(v))].sort());
    }
  }
});

test("every gauge, missing-gauge reason and timeline gap has a message", async () => {
  const zhTW = (await import("./locales/zh-TW.json")).default;
  const { JOB_GAUGES } = await import("./job-gauges");
  for (const job of Object.values(JOB_GAUGES)) {
    for (const g of job.gauges) expect(zhTW.gauge).toHaveProperty([g.key]);
    if (job.missing) expect(zhTW.gaugeMissing).toHaveProperty([job.missing]);
  }
  expect(zhTW.gaugeMissing).toHaveProperty(["synced"]);
  const { timelineGaps } = await import("./timeline");
  const empty = {
    progress: undefined,
    enemyCasts: [],
    downtime: [],
    buffBands: [],
    rows: [{ player: 1, skills: [], effects: [] }],
  };
  const withCurveGap = { ...empty, progress: { curve: undefined } };
  for (const w of [empty, withCurveGap])
    for (const key of timelineGaps(w as never, 1))
      expect(zhTW.gap).toHaveProperty([key]);
});

test("plural forms follow the count", async () => {
  const { createI18n } = await import("vue-i18n");
  const en = (await import("./locales/en.json")).default;
  const zhTW = (await import("./locales/zh-TW.json")).default;
  const { t } = createI18n({
    legacy: false,
    locale: "en",
    messages: { en, "zh-TW": zhTW },
  }).global;
  expect(t("file.fights", { n: 1 }, 1)).toBe("1 fight");
  expect(t("file.fights", { n: 3 }, 3)).toBe("3 fights");
  expect(t("idle.skipped", { n: 1 }, 1)).toBe(
    "1 gap with a death in between is not counted.",
  );
  expect(t("idle.skipped", { n: 2 }, 2)).toBe(
    "2 gaps with a death in between are not counted.",
  );
  // Leading spaces outside plural messages are kept: they join English phrases.
  expect([t("pet"), t("timeline.weaveLong")]).toEqual([
    " (pet)",
    " (possibly a mechanic)",
  ]);
  expect(t("files.duplicates", { n: 2 }, { plural: 2, locale: "zh-TW" })).toBe(
    "略過 2 個已經加入的檔案（名稱、大小與修改時間都相同）。",
  );
});

// Messages the page calls with a plural count; only these may have "a | b" forms.
const PLURAL = new Set(
  `file.fights gaugeTable.down idle.skipped weave.long cooldown.chargeCount
  cooldown.early files.duplicates viewer.bannerFile share.made share.fileSub
  person.idleShare person.weaveCount person.castCount person.allSkills home.sampleCount
  timeline.weaveTitle burst.skipped finding.raidwide
  finding.burst session.idle rotation.blm.summary rotation.triplecast.summary rotation.dance.moves
  share.days myShares.confirmAll myShares.failedAll myShares.daysLeft home.showPicked home.pulls
  fights.logs fights.logCount settings.reports settings.tokens settings.confirm check.todoCount check.metCount check.passed
  check.observed check.burstWhat check.comboWhat check.cooldownWhat timeline.bareValue timeline.moreRows`.split(
    /\s+/,
  ),
);

test("only messages given a count have plural forms", async () => {
  for (const locale of ["zh-TW", "zh-CN", "en", "ja"]) {
    const messages = (await import(`./locales/${locale}.json`)).default;
    for (const key of keys(messages)) {
      const text = key
        .split(".")
        .reduce<unknown>((o, p) => (o as Record<string, unknown>)[p], messages);
      if (String(text).includes("|"))
        expect(PLURAL.has(key), `${locale} ${key}`).toBe(true);
    }
  }
  const sources = Object.values(
    import.meta.glob<string>("./**/*.vue", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  );
  for (const key of PLURAL)
    expect(
      sources.some((s) => s.includes(`"${key}"`) || s.includes(`'${key}'`)),
      `${key} is used`,
    ).toBe(true);
});

test("every message key written out in the code exists", async () => {
  const messages = new Set(keys((await import("./locales/en.json")).default));
  const sources = import.meta.glob<string>(
    ["./**/*.vue", "./**/*.ts", "!./**/*.test.ts"],
    {
      query: "?raw",
      import: "default",
      eager: true,
    },
  );
  const missing = Object.entries(sources).flatMap(([file, s]) =>
    [...s.matchAll(/\bt\(\s*["'`]([a-zA-Z][\w]*(?:\.[\w]+)+)["'`]/g)]
      .map((m) => m[1] ?? "")
      .filter(
        (k) =>
          !messages.has(k) && ![...messages].some((m) => m.startsWith(`${k}.`)),
      )
      .map((k) => `${file} ${k}`),
  );
  expect(missing).toEqual([]);
});

// One way to name a member everywhere: "name・job" (en "name · job"), never "name (job)".
test("every text that names a member with their job writes name・job", async () => {
  const sep = { en: " · ", ja: "・", "zh-TW": "・", "zh-CN": "・" } as const;
  for (const [locale, mark] of Object.entries(sep)) {
    const messages = (await import(`./locales/${locale}.json`)).default;
    const texts: string[] = [];
    const walk = (v: unknown) =>
      typeof v === "string"
        ? texts.push(v)
        : v && typeof v === "object" && Object.values(v).forEach(walk);
    walk(messages);
    const both = texts.filter(
      (s) => s.includes("{player}") && s.includes("{job}"),
    );
    expect(both.length).toBeGreaterThan(2);
    for (const s of both) expect(s).toContain(`{player}${mark}{job}`);
  }
});
