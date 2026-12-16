import type { Entry } from "./entry";

// A killed worker sends nothing, so silence is the signal. Progress comes at least every slice (4 MiB).
export const SILENCE_MS = 60_000;

// Calls lost once when kick is not called within ms; stop cancels it.
export function watchdog(ms: number, lost: () => void) {
  let timer = setTimeout(lost, ms);
  return {
    kick() {
      clearTimeout(timer);
      timer = setTimeout(lost, ms);
    },
    stop() {
      clearTimeout(timer);
    },
  };
}

// The file being read fails and keeps the windows already shown; finished and waiting files stay as they are.
export function markLost(
  entries: readonly Entry[],
  kind: NonNullable<Entry["failureKind"]>,
): Entry[] {
  return entries.map((e) =>
    e.state === "reading"
      ? Object.freeze({
          ...e,
          state: "error" as const,
          failure: kind,
          failureKind: kind,
        })
      : e,
  );
}
