import { ref } from "vue";

// The size the share dialog shows: measured again on every ask, since the same choice can stand for another report
// (another log read as the same file slot). An answer for an earlier ask that comes in late is dropped.
export function shareSize(
  measure: () =>
    | ((choice: string, names: boolean) => Promise<number | undefined>)
    | undefined,
) {
  const size = ref<number>();
  let asked = 0;
  async function update(choice: string, names: boolean) {
    const ask = ++asked;
    size.value = undefined;
    const m = measure();
    if (!m || !choice) return;
    const bytes = await m(choice, names);
    if (ask === asked) size.value = bytes;
  }
  return { size, update };
}
