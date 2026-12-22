import { expect, test } from "vitest";
import { nextTick, ref } from "vue";
import { lastShown } from "./last-shown";

// A sheet slides out after it is told to close, so what it showed must stay until it is gone.
test("a closing sheet keeps showing its last item while it slides out", async () => {
  const index = ref<number | undefined>(undefined);
  const shown = lastShown(() => index.value);
  expect(shown.value).toBeUndefined();
  index.value = 2;
  await nextTick();
  expect(shown.value).toBe(2);
  index.value = 3;
  await nextTick();
  expect(shown.value).toBe(3);
  index.value = undefined;
  await nextTick();
  expect(shown.value).toBe(3);
});
