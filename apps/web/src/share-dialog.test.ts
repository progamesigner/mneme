import { afterEach, expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import en from "./locales/en.json";
import ShareDialog, {
  type ShareBlock,
  type ShareChoice,
} from "./ShareDialog.vue";

async function dialogText(
  choices: readonly ShareChoice[],
  blocked: readonly ShareBlock[],
) {
  const app = createSSRApp({
    render: () =>
      h(ShareDialog, {
        choices,
        blocked,
        share: async () => ({ ok: false as const, problem: "failed" as const }),
        remove: async () => undefined,
      }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  return html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
}

// A log still being read, stopped, or failed has an incomplete report: the dialog says why it is not offered.
test("the share dialog explains why a log cannot be shared", async () => {
  const none = await dialogText(
    [],
    [
      { file: "a.log", reason: "reading" },
      { file: "b.log", reason: "incomplete" },
    ],
  );
  expect(none).toContain("a.log is still being read");
  expect(none).toContain("b.log was not read to the end");
  expect(none).not.toContain("What to share");
  expect(none).not.toContain("Keep for");
  expect(none).toContain("Close");

  const some = await dialogText(
    [{ id: "file-0", kind: "file", label: "c.log" }],
    [{ file: "b.log", reason: "incomplete" }],
  );
  expect(some).toContain("What to share");
  expect(some).toContain("b.log was not read to the end");

  const all = await dialogText(
    [{ id: "file-0", kind: "file", label: "c.log" }],
    [],
  );
  expect(all).not.toContain("not read to the end");
  expect(all).not.toContain("still being read");
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Both buttons make the link; "Share" then opens the system share menu, so it is offered only where there is one.
test("the share dialog offers the share menu only where the browser has one", async () => {
  const choices = [{ id: "file-0", kind: "file" as const, label: "c.log" }];
  const buttons = (text: string) =>
    text
      .slice(text.indexOf("Cancel"))
      .trim()
      .split(/\s+(?=[A-Z])/);
  expect(buttons(await dialogText(choices, []))).toEqual([
    "Cancel",
    "Copy link",
  ]);
  vi.stubGlobal("navigator", { share: async () => {} });
  expect(buttons(await dialogText(choices, []))).toEqual([
    "Cancel",
    "Copy link",
    "Share",
  ]);
});
