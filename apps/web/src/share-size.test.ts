import { expect, test } from "vitest";
import { shareSize } from "./share-size";

test("the share size is measured on every ask, even for the same choice, and a late answer is dropped", async () => {
  const answers: ((n: number) => void)[] = [];
  const asks: string[] = [];
  const { size, update } = shareSize(() => (choice, names) => {
    asks.push(`${choice}|${names}`);
    return new Promise((done) => answers.push(done));
  });
  const first = update("file-0", false);
  answers[0]?.(1000);
  await first;
  expect(size.value).toBe(1000);
  // The dialog opened again on the same choice, now another log: asked again, and nothing shown until it answers.
  const second = update("file-0", false);
  expect(size.value).toBeUndefined();
  const third = update("file-0", true);
  answers[2]?.(3000);
  await third;
  answers[1]?.(2000);
  await second;
  expect(size.value).toBe(3000);
  expect(asks).toEqual(["file-0|false", "file-0|false", "file-0|true"]);
});
