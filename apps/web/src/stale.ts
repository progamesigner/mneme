import { type InjectionKey, inject } from "vue";

// The analysis version that computed a file's report when it is not the current one (a saved report opened from
// an earlier version), by the file's position; views mark those pulls wherever they sit beside current ones.
export const STALE: InjectionKey<(file: number) => number | undefined> =
  Symbol("stale");

export const useStale = () => inject(STALE, () => undefined);

// The warning over the page: banner names the one older version that computed everything shown; mixed means some
// of the pulls shown come from older versions and are marked. stale holds each file's entry (Entry.stale).
export function staleNotice(
  stale: readonly (number | undefined)[],
  place:
    | { view: "pull"; file: number | undefined }
    | { view: "session"; file: number | undefined }
    | { view: "files" },
): { kind: "banner"; v: number } | { kind: "mixed" } | undefined {
  if (place.view === "files") return undefined;
  if (place.view === "pull") {
    const v = place.file === undefined ? undefined : stale[place.file];
    return v === undefined ? undefined : { kind: "banner", v };
  }
  const shown = place.file === undefined ? stale : [stale[place.file]];
  const old = shown.filter((v) => v !== undefined);
  const [first] = old;
  if (first === undefined) return undefined;
  return old.length === shown.length && old.every((v) => v === first)
    ? { kind: "banner", v: first }
    : { kind: "mixed" };
}
