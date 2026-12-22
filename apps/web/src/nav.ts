// Browser history for the app's places, so Back and Forward move inside the page instead of leaving it.
// An entry's state names the open files (it stays in this browser); its address comes from route.ts.

export type View = "home" | "fights" | "pull";
export type Place = Readonly<{
  view: View;
  // The files shown together, by fileKey, one per line.
  scope?: string | undefined;
  selected?: string | undefined;
  person?: number | undefined;
  death?: number | undefined;
}>;
// What one history entry keeps: the place, and where the page was scrolled and focused when it was left.
export type Entry = Readonly<{
  mneme: 1;
  place: Place;
  depth: number;
  scroll: number;
  focus?: string;
}>;

const KEYS = ["view", "scope", "selected", "person", "death"] as const;

export function samePlace(a: Place, b: Place): boolean {
  return KEYS.every((k) => a[k] === b[k]);
}

// A new entry for going deeper or elsewhere; another pull of the same view only replaces the entry,
// so switching pulls does not fill the Back list.
export function step(from: Place, to: Place): "none" | "push" | "replace" {
  if (samePlace(from, to)) return "none";
  const sideways =
    from.view === "pull" &&
    to.view === "pull" &&
    from.selected !== to.selected &&
    from.person === to.person &&
    from.death === undefined &&
    to.death === undefined;
  // Paging through the death sheet's previous and next is also sideways.
  const paging =
    from.death !== undefined &&
    to.death !== undefined &&
    samePlace({ ...from, death: 0 }, { ...to, death: 0 });
  return sideways || paging ? "replace" : "push";
}

export function readEntry(state: unknown): Entry | undefined {
  if (typeof state !== "object" || state === null) return undefined;
  const e = state as Partial<Entry>;
  if (
    e.mneme !== 1 ||
    typeof e.place !== "object" ||
    e.place === null ||
    typeof e.depth !== "number"
  )
    return undefined;
  const view = e.place.view;
  if (view !== "home" && view !== "fights" && view !== "pull") return undefined;
  return e as Entry;
}

export type HistoryLike = Pick<
  History,
  "state" | "pushState" | "replaceState" | "scrollRestoration" | "back"
>;

// Keeps history in step with the shown place. record() after each change made on the page; restore()
// on popstate gives the entry to show. A place restored from history is not recorded again.
// Going to the place one entry back (closing a member or a sheet) is history.back(), so Back after a close
// does not reopen it; popstate then brings that entry's scroll and focus.
// url gives a place's address; undefined keeps the address as it is.
export function createNav(
  history: HistoryLike,
  now: () => Place,
  url: (place: Place) => string | undefined = () => undefined,
) {
  history.scrollRestoration = "manual";
  let shown = now();
  let depth = 0;
  // The places of this session's entries by depth, as far as this page wrote them.
  const trail: Place[] = [shown];
  const write = (place: Place, scroll: number, focus?: string): Entry => ({
    mneme: 1,
    place,
    depth,
    scroll,
    ...(focus === undefined ? {} : { focus }),
  });
  history.replaceState(write(shown, 0), "", url(shown));
  return {
    // Called after the page changed its place, with the scroll and focus it had before.
    record(scroll: number, focus: string | undefined) {
      const next = now();
      const kind = step(shown, next);
      if (kind === "none") return;
      const old = readEntry(history.state);
      shown = next;
      if (kind === "replace") {
        trail[depth] = next;
        history.replaceState(write(next, old?.scroll ?? 0), "", url(next));
        return;
      }
      const before = trail[depth - 1];
      if (depth > 0 && before && samePlace(before, next)) {
        depth--;
        history.back();
        return;
      }
      history.replaceState(
        write(old?.place ?? trail[depth] ?? next, scroll, focus),
        "",
      );
      depth++;
      trail.length = depth;
      trail.push(next);
      history.pushState(write(next, 0), "", url(next));
    },
    // After a restore the page may show a different place (a window that is gone), or the place got an address
    // (its report was saved): write that one instead.
    sync() {
      shown = now();
      trail[depth] = shown;
      const old = readEntry(history.state);
      history.replaceState(
        write(shown, old?.scroll ?? 0, old?.focus),
        "",
        url(shown),
      );
    },
    // The entry popstate arrived at, or undefined for a state this page did not write.
    restore(state: unknown): Entry | undefined {
      const entry = readEntry(state);
      if (!entry) return undefined;
      shown = entry.place;
      depth = entry.depth;
      trail[depth] = entry.place;
      return entry;
    },
  };
}

// Where focus goes after popstate: the element the entry kept, else main, unless focus is already on the page
// (closing a sheet goes back in history, and the dialog has put focus back on the button that opened it).
export function restoredFocus(
  kept: string | undefined,
  active: Element | null,
  doc: Pick<Document, "getElementById" | "querySelector" | "body">,
): HTMLElement | undefined {
  const target = kept === undefined ? null : doc.getElementById(kept);
  if (target) return target;
  if (kept === undefined && active?.isConnected && active !== doc.body)
    return undefined;
  return doc.querySelector<HTMLElement>("main") ?? undefined;
}
