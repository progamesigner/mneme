import { describe, expect, it } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import AboutSheet from "./AboutSheet.vue";
import { ABOUT, aboutOf, aboutPanel } from "./about";
import en from "./locales/en.json";
import {
  createNav,
  type Entry,
  type HistoryLike,
  type Place,
  readEntry,
  restoredFocus,
  step,
} from "./nav";

it("shows the data sources with descriptions in their explanation sheet", async () => {
  const app = createSSRApp({
    render: () => h(AboutSheet, { topic: "sources" }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  expect(html).toContain("https://xivapi.com/");
  expect(html).toContain("https://github.com/OverlayPlugin/cactbot");
  expect(html).toContain("https://github.com/xivanalysis/xivanalysis");
  expect(html).toContain(en.sources.xivapi);
  expect(html).toContain(en.sources.cactbot);
  expect(html).toContain(en.sources.xivanalysis);
  expect(html).toContain(en.sources.copyright);
});

it("shows calculation methods expanded without collapsible details", async () => {
  const app = createSSRApp({
    render: () => h(AboutSheet, { topic: "method" }),
  });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  const html = await renderToString(app);
  expect(html).not.toContain("<details");
  expect(html).toContain(en.method.fights.title);
  expect(html).toContain(en.method.statuses.text);
});

it("keeps old explanation addresses and maps their sections to three panels", () => {
  expect(ABOUT).toEqual(["method", "privacy", "licenses"]);
  for (const [hash, topic, panel] of [
    ["#method", "method", "method"],
    ["#support", "support", "method"],
    ["#privacy", "privacy", "privacy"],
    ["#sources", "sources", "licenses"],
    ["#licenses", "licenses", "licenses"],
  ] as const) {
    expect(aboutOf(hash)).toBe(topic);
    expect(aboutPanel(topic)).toBe(panel);
  }
  expect(aboutOf("#unrelated")).toBeUndefined();
});

// An in-memory history with a cursor, like the browser's session history.
function fakeHistory() {
  const entries: unknown[] = [null];
  const urls: string[] = ["/"];
  let at = 0;
  const h = {
    scrollRestoration: "auto" as ScrollRestoration,
    get state() {
      return entries[at];
    },
    pushState(state: unknown, _: string, url?: string) {
      entries.splice(at + 1);
      urls.splice(at + 1);
      entries.push(state);
      urls.push(url ?? urls[at] ?? "/");
      at++;
    },
    replaceState(state: unknown, _: string, url?: string) {
      entries[at] = state;
      if (url !== undefined) urls[at] = url;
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
    get url() {
      return urls[at];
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
    expect(step({ view: "home" }, { view: "fights" })).toBe("push");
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
      place: { view: "fights" },
      depth: 2,
      scroll: 3,
    };
    expect(readEntry(e)).toEqual(e);
  });
});

describe("createNav", () => {
  it("records deeper places, keeps scroll and focus, and goes back without new entries", () => {
    const h = fakeHistory();
    let place: Place = { view: "home" };
    const nav = createNav(h, () => place);
    expect(h.scrollRestoration).toBe("manual");
    place = { view: "fights" };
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
    expect(nav.restore(h.back())?.place).toEqual({ view: "fights" });
    expect(nav.restore(h.forward())?.place.selected).toBe("w1");
  });

  it("switching pulls replaces the entry", () => {
    const h = fakeHistory();
    let place: Place = { view: "fights" };
    const nav = createNav(h, () => place);
    place = { view: "pull", selected: "a" };
    nav.record(0, undefined);
    for (const k of ["b", "c", "a", "b"]) {
      place = { view: "pull", selected: k };
      nav.record(0, undefined);
    }
    expect(h.length).toBe(2);
    expect(nav.restore(h.back())?.place).toEqual({ view: "fights" });
  });

  it("a new place after going back drops the forward entries", () => {
    const h = fakeHistory();
    let place: Place = { view: "home" };
    const nav = createNav(h, () => place);
    place = { view: "fights" };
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

  it("writes each place's address, and sync writes a new one", () => {
    const h = fakeHistory();
    let place: Place = { view: "home" };
    const addresses = new Map<string | undefined, string>([
      ["a", "/r/abcdefghij"],
    ]);
    const nav = createNav(
      h,
      () => place,
      (p) => (p.view === "home" ? "/" : (addresses.get(p.scope) ?? "/")),
    );
    place = { view: "fights", scope: "a" };
    nav.record(0, undefined);
    expect(h.url).toBe("/r/abcdefghij");
    place = { view: "fights", scope: "b" };
    nav.record(0, undefined);
    expect(h.url).toBe("/");
    addresses.set("b", "/r/bbbbbbbbbb");
    nav.sync();
    expect(h.url).toBe("/r/bbbbbbbbbb");
    nav.restore(h.back());
    expect(h.url).toBe("/r/abcdefghij");
  });

  it("sync rewrites the entry when the page could not show the restored place", () => {
    const h = fakeHistory();
    let place: Place = { view: "home" };
    const nav = createNav(h, () => place);
    place = { view: "pull", selected: "gone" };
    nav.record(0, undefined);
    nav.restore(h.state);
    place = { view: "home" };
    nav.sync();
    expect(readEntry(h.state)?.place).toEqual({ view: "home" });
    expect(h.length).toBe(2);
  });
});

describe("restoredFocus", () => {
  const el = (id: string, connected = true) =>
    ({ id, isConnected: connected }) as unknown as HTMLElement;
  const main = el("main");
  const body = el("body");
  const doc = (els: HTMLElement[]) => ({
    getElementById: (id: string) => els.find((e) => e.id === id) ?? null,
    querySelector: () => main,
    body,
  });
  it("focuses the element the entry kept", () => {
    const kept = el("timeline");
    expect(restoredFocus("timeline", el("x"), doc([kept]))).toBe(kept);
  });
  it("leaves focus where a closed sheet put it back when the entry kept none", () => {
    const opener = el("");
    expect(restoredFocus(undefined, opener, doc([]))).toBeUndefined();
  });
  it("falls back to main when focus was lost", () => {
    expect(restoredFocus(undefined, body, doc([]))).toBe(main);
    expect(restoredFocus(undefined, el("", false), doc([]))).toBe(main);
    expect(restoredFocus(undefined, null, doc([]))).toBe(main);
  });
});
