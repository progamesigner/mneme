import { expect, test } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import en from "./locales/en.json";
import ShareDialog, {
  type ShareBlock,
  type ShareChoice,
} from "./ShareDialog.vue";
import type { PreviewMember } from "./share-preview";

async function dialogHtml(
  choices: readonly ShareChoice[],
  blocked: readonly ShareBlock[],
  preview?: (choice: string, names: boolean) => readonly PreviewMember[],
) {
  const app = createSSRApp({
    render: () =>
      h(ShareDialog, {
        choices,
        blocked,
        share: async () => ({ ok: false as const, problem: "failed" as const }),
        remove: async () => undefined,
        ...(preview ? { preview } : {}),
      }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  return renderToString(app);
}
async function dialogText(...args: Parameters<typeof dialogHtml>) {
  return (await dialogHtml(...args))
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ");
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
  expect(none).not.toContain("What to send");
  expect(none).not.toContain("Link expires after");
  expect(none).toContain("Close");

  const some = await dialogText(
    [{ id: "file-0", kind: "file", label: "c.log" }],
    [{ file: "b.log", reason: "incomplete" }],
  );
  expect(some).toContain("What to send");
  expect(some).toContain("b.log was not read to the end");

  const all = await dialogText(
    [{ id: "file-0", kind: "file", label: "c.log" }],
    [],
  );
  expect(all).not.toContain("not read to the end");
  expect(all).not.toContain("still being read");
});

// One button sends; copying and the share menu come with the link, after it is made.
test("the share dialog has one button that sends, and it says so", async () => {
  const choices = [{ id: "file-0", kind: "file" as const, label: "c.log" }];
  const text = await dialogText(choices, []);
  expect(text.slice(text.indexOf("Cancel")).trim()).toBe(
    "Cancel Send and make a link",
  );
});

// The header's "Show names" is the reader's own setting; a share starts with numbers whatever it is.
test("the share dialog starts with numbers and previews the members as the shared page will", async () => {
  const choices = [{ id: "pull", kind: "window" as const, label: "Pull 1" }];
  const asked: boolean[] = [];
  const text = await dialogText(choices, [], (_, names) => {
    asked.push(names);
    return [
      { player: 7, abbreviation: "WHM", number: 2, name: undefined },
      { player: 3, abbreviation: "PLD", number: 1, name: undefined },
    ];
  });
  expect(asked).toEqual([false]);
  expect(text).toContain("Player 2 Player 1");
});

test("the names explanation stays available without repeating the default privacy details", async () => {
  const html = await dialogHtml(
    [{ id: "pull", kind: "window", label: "Pull 1" }],
    [],
  );
  expect(html).toMatch(
    /<button[^>]+aria-label="Show character names on the shared page"/,
  );
  expect(html).toMatch(/popover class="tip(?: [^"]*)?"/);
  expect(html.split("The link holds no character names")).toHaveLength(2);
  expect(html).toContain(en.share.where);
});
