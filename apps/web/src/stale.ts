import { type InjectionKey, inject } from "vue";

// The analysis version that computed a file's report when it is not the current one (a saved report opened from
// an earlier version), by the file's position; views mark those pulls wherever they sit beside current ones.
export const STALE: InjectionKey<(file: number) => number | undefined> =
  Symbol("stale");

export const useStale = () => inject(STALE, () => undefined);

// Logs chosen from a stale report's tip, read as if chosen on the home page.
export const PICK_LOGS: InjectionKey<(files: FileList | null) => void> =
  Symbol("pick-logs");

// The warning over the page: banner names the one older version that computed everything shown; mixed means some
// of the pulls shown come from older versions and are marked. stale holds each file's entry (Entry.stale); files
// are the positions of the files on the fights page.
export function staleNotice(
  stale: readonly (number | undefined)[],
  place:
    | { view: "pull"; file: number | undefined }
    | { view: "fights"; files: readonly number[] }
    | { view: "home" },
): { kind: "banner"; v: number } | { kind: "mixed" } | undefined {
  if (place.view === "home") return undefined;
  if (place.view === "pull") {
    const v = place.file === undefined ? undefined : stale[place.file];
    return v === undefined ? undefined : { kind: "banner", v };
  }
  const shown = place.files.map((i) => stale[i]);
  const old = shown.filter((v) => v !== undefined);
  const [first] = old;
  if (first === undefined) return undefined;
  return old.length === shown.length && old.every((v) => v === first)
    ? { kind: "banner", v: first }
    : { kind: "mixed" };
}
