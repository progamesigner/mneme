import { expect, test } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import en from "../locales/en.json";
import BuffSwitches from "./BuffSwitches.vue";

async function switches(props: {
  show: boolean;
  split: boolean;
  canSplit: boolean;
  active: boolean;
}) {
  const app = createSSRApp({ render: () => h(BuffSwitches, props) });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  return [...html.matchAll(/<input[^>]*>/g)].map(([tag]) => ({
    on: /\schecked/.test(tag),
    disabled: /\sdisabled/.test(tag),
  }));
}

// Both switches always take their place, so turning one on never moves the other or the scale beside them.
test("the buff switches stay in place, disabled where they do not apply, and keep the choice for later", async () => {
  const base = { show: false, split: false, canSplit: true, active: true };
  expect(await switches(base)).toEqual([
    { on: false, disabled: false },
    { on: false, disabled: true },
  ]);
  expect(await switches({ ...base, show: true, split: true })).toEqual([
    { on: true, disabled: false },
    { on: true, disabled: false },
  ]);
  // Taken damage or healing: both off and disabled; back on DPS, the same props show them on again.
  expect(
    await switches({ ...base, show: true, split: true, active: false }),
  ).toEqual([
    { on: false, disabled: true },
    { on: false, disabled: true },
  ]);
  // Coverage off keeps split's choice but shows it off.
  expect(await switches({ ...base, show: false, split: true })).toEqual([
    { on: false, disabled: false },
    { on: false, disabled: true },
  ]);
  expect(await switches({ ...base, canSplit: false })).toHaveLength(1);
});
