import { type Ref, ref, watch } from "vue";

// The last defined value of source: a sheet keeps showing it while it slides out after being closed.
export function lastShown<T>(
  source: () => T | undefined,
): Readonly<Ref<T | undefined>> {
  const last = ref(source()) as Ref<T | undefined>;
  watch(source, (value) => {
    if (value !== undefined) last.value = value;
  });
  return last;
}
