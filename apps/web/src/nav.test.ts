import { describe, expect, it } from "vitest";
import {
  createNav,
  type Entry,
  type HistoryLike,
  type Place,
  readEntry,
  step,
} from "./nav";

// An in-memory history with a cursor, like the browser's session history.
function fakeHistory() {
  const entries: unknown[] = [null];
  let at = 0;
  const h = {
    scrollRestoration: "auto" as ScrollRestoration,
    get state() {
      return entries[at];
    },
    pushState(state: unknown) {
      entries.splice(at + 1);
      entries.push(state);
      at++;
    },
    replaceState(state: unknown) {
      entries[at] = state;
    },
    back() {
      at = Math.max(0, at - 1);
      return entries[at];
    },
    forward() {
      at = Math.min(entries.length - 1, at + 1);
      return entries[at];
    },
    get length() {
      return entries.length;
    },
    get at() {
      return at;
    },
  };
  return h as typeof h & HistoryLike;
}

describe("step", () => {
  const pull = (selected: string, extra: Partial<Place> = {}): Place => ({
    view: "pull",
    selected,
    ...extra,
  });
  it("does nothing for the same place", () => {
    expect(step(pull("a"), pull("a"))).toBe("none");
  });
  it("replaces when only the pull changes", () => {
    expect(step(pull("a"), pull("b"))).toBe("replace");
    expect(step(pull("a", { person: 2 }), pull("b", { person: 2 }))).toBe(
      "replace",
    );
  });
  it("replaces when paging through deaths", () => {
    expect(step(pull("a", { death: 0 }), pull("a", { death: 1 }))).toBe(
      "replace",
    );
  });
  it("pushes for a new view, a member or a death sheet", () => {
    expect(step({ view: "files" }, { view: "session" })).toBe("push");
    expect(step(pull("a"), pull("a", { person: 1 }))).toBe("push");
    expect(step(pull("a"), pull("a", { death: 0 }))).toBe("push");
    expect(step(pull("a", { person: 1 }), pull("b"))).toBe("push");
  });
});

describe("readEntry", () => {
  it("ignores states this page did not write", () => {
    expect(readEntry(null)).toBeUndefined();
    expect(readEntry({ place: { view: "pull" } })).toBeUndefined();
    expect(readEntry({ mneme: 1, place: { view: "x" } })).toBeUndefined();
    const e: Entry = {
      mneme: 1,
      place: { view: "session" },
      depth: 2,
      scroll: 3,
    };
    expect(readEntry(e)).toEqual(e);
  });
});

describe("createNav", () => {
  it("records deeper places, keeps scroll and focus, and goes back without new entries", () => {
    const h = fakeHistory();
    let place: Place = { view: "files" };
    const nav = createNav(h, () => place);
    expect(h.scrollRestoration).toBe("manual");
    place = { view: "session" };
    nav.record(0, undefined);
    place = { view: "pull", selected: "w1" };
    nav.record(120, "pull-w1");
    place = { view: "pull", selected: "w1", person: 3 };
    nav.record(400, "member-3");
    expect(h.length).toBe(4);

    const back = nav.restore(h.back());
    expect(back?.place).toEqual({ view: "pull", selected: "w1" });
    expect(back?.scroll).toBe(400);
    expect(back?.focus).toBe("member-3");
    // The page shows the restored place; recording it adds nothing.
    place = back?.place ?? place;
    nav.record(400, "member-3");
    expect(h.length).toBe(4);
    expect(nav.restore(h.back())?.place).toEqual({ view: "session" });
    expect(nav.restore(h.forward())?.place.selected).toBe("w1");
  });

  it("switching pulls replaces the entry", () => {
    const h = fakeHistory();
    let place: Place = { view: "session" };
    const nav = createNav(h, () => place);
    place = { view: "pull", selected: "a" };
    nav.record(0, undefined);
    for (const k of ["b", "c", "a", "b"]) {
      place = { view: "pull", selected: k };
      nav.record(0, undefined);
    }
    expect(h.length).toBe(2);
    expect(nav.restore(h.back())?.place).toEqual({ view: "session" });
  });

  it("a new place after going back drops the forward entries", () => {
    const h = fakeHistory();
    let place: Place = { view: "files" };
    const nav = createNav(h, () => place);
    place = { view: "session" };
    nav.record(0, undefined);
    place = { view: "pull", selected: "a" };
    nav.record(0, undefined);
    place = nav.restore(h.back())?.place ?? place;
    place = { view: "pull", selected: "b" };
    nav.record(0, undefined);
    expect(h.length).toBe(3);
    expect(readEntry(h.state)?.place).toEqual({ view: "pull", selected: "b" });
    expect(readEntry(h.forward())?.place.selected).toBe("b");
  });

  it("closing a member goes back instead of adding an entry", () => {
    const h = fakeHistory();
    let place: Place = { view: "pull", selected: "a" };
    const nav = createNav(h, () => place);
    place = { view: "pull", selected: "a", person: 2 };
    nav.record(300, "member-2");
    place = { view: "pull", selected: "a", person: 2, death: 0 };
    nav.record(900, undefined);
    expect(h.at).toBe(2);
    // The sheet closes from the page: history goes back, and popstate brings the member page's scroll.
    place = { view: "pull", selected: "a", person: 2 };
    nav.record(0, undefined);
    expect(h.at).toBe(1);
    expect(nav.restore(h.state)?.scroll).toBe(900);
    place = { view: "pull", selected: "a" };
    nav.record(0, undefined);
    expect(h.at).toBe(0);
    const e = nav.restore(h.state);
    expect(e?.focus).toBe("member-2");
    expect(e?.scroll).toBe(300);
    expect(h.length).toBe(3);
  });

  it("sync rewrites the entry when the page could not show the restored place", () => {
    const h = fakeHistory();
    let place: Place = { view: "files" };
    const nav = createNav(h, () => place);
    place = { view: "pull", selected: "gone" };
    nav.record(0, undefined);
    nav.restore(h.state);
    place = { view: "files" };
    nav.sync();
    expect(readEntry(h.state)?.place).toEqual({ view: "files" });
    expect(h.length).toBe(2);
  });
});
