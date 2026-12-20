import { expect, test } from "vitest";
import { hasShareSheet, openShareSheet } from "./share-sheet";

const url = "https://example.invalid/s/id#key";

test("a browser without navigator.share has no share menu", () => {
  expect(hasShareSheet({})).toBe(false);
  expect(hasShareSheet({ share: async () => {} })).toBe(true);
});

test("the share menu gets only the link", async () => {
  const sent: ShareData[] = [];
  const result = await openShareSheet(url, {
    share: async (data) => {
      sent.push(data ?? {});
    },
  });
  expect(result).toBe("shared");
  expect(sent).toEqual([{ url }]);
});

// Closing the menu is the person's choice; a refusal (no recent click) means the page should ask for another click.
test("closing the menu is told apart from the browser refusing it", async () => {
  const failing = (name: string) => ({
    share: async () => {
      throw new DOMException("", name);
    },
  });
  expect(await openShareSheet(url, failing("AbortError"))).toBe("cancelled");
  expect(await openShareSheet(url, failing("NotAllowedError"))).toBe("refused");
  expect(await openShareSheet(url, failing("TypeError"))).toBe("refused");
});
