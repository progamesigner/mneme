import { expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "./format";
import en from "./locales/en.json";
import PullView from "./PullView.vue";
import { buildReport, type FileWindow, groupFiles } from "./report";
import SessionView from "./SessionView.vue";
import ShareHome from "./ShareHome.vue";
import {
  encodeShare,
  payloadText,
  ShareError,
  type SharePayload,
  sharePayload,
} from "./share";
import { firstPullOf, openShare, shareEntry } from "./share-flow";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

// Anyone can encrypt any JSON under a key of their own and send the link. These payloads take a real share apart and
// go the whole way a viewer takes them: decrypt, decode, the landing page, the overview, and every pull and member
// page. Whatever the payload holds, the page must not run its text as markup, change shared prototypes, or hang.
vi.stubGlobal("matchMedia", () => ({
  matches: false,
  addEventListener() {},
  removeEventListener() {},
}));

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const pull = report.windows.find((w) => w.status === "summary");
const base = (names: boolean, kind: "file" | "window") =>
  JSON.parse(
    payloadText(
      sharePayload(
        report,
        kind === "file" ? { kind } : { kind, windowId: pull?.windowId ?? 0 },
        names,
      ),
    ),
  );

const MARK = `"'><mneme-pwn onerror=globalThis.pwned=1></mneme-pwn><script>globalThis.pwned=1</script>`;
// Values the code branches on rather than shows.
const SWITCHES = new Set(["kind", "status", "outcome", "group", "$"]);

type Json = unknown;
const map = (
  value: Json,
  at: (v: Json, key: string) => Json,
  key = "",
): Json => {
  if (Array.isArray(value)) return value.map((v) => map(v, at, key));
  if (value !== null && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, map(v, at, k)]),
    );
  return at(value, key);
};
const marked = (all: boolean) => (v: Json, key: string) =>
  typeof v === "string" && (all || !SWITCHES.has(key)) ? `${v}${MARK}` : v;
const numbers = (n: number) => (v: Json) => (typeof v === "number" ? n : v);
const timeKeys = new Set([
  "durationMs",
  "offsetMs",
  "at",
  "times",
  "starts",
  "spans",
]);
const times = (n: number) => (v: Json, key: string) =>
  typeof v === "number" && timeKeys.has(key) ? n : v;
// Text of a payload with "__proto__" and "constructor" keys at every level, as JSON can carry them.
const polluted = (payload: Json) =>
  JSON.stringify(payload).replaceAll(
    /\{"/g,
    '{"__proto__":{"pwned":1},"constructor":{"prototype":{"pwned":1}},"',
  );

const cases: [string, () => string][] = [];
for (const names of [true, false])
  for (const kind of ["file", "window"] as const) {
    const at = `${kind}, names ${names}`;
    const p = () => base(names, kind);
    cases.push(
      [
        `markup in shown text: ${at}`,
        () => JSON.stringify(map(p(), marked(false))),
      ],
      [
        `markup in every string: ${at}`,
        () => JSON.stringify(map(p(), marked(true))),
      ],
      [`prototype keys: ${at}`, () => polluted(p())],
      [`huge numbers: ${at}`, () => JSON.stringify(map(p(), numbers(1e300)))],
      [
        `negative numbers: ${at}`,
        () => JSON.stringify(map(p(), numbers(-1e15))),
      ],
      [`fractions: ${at}`, () => JSON.stringify(map(p(), numbers(0.5)))],
      [`long times: ${at}`, () => JSON.stringify(map(p(), times(1e15)))],
      [
        `times at the limit: ${at}`,
        () => JSON.stringify(map(p(), times(30 * 86_400_000))),
      ],
      [
        `numbers as text: ${at}`,
        () =>
          JSON.stringify(
            map(p(), (v) => (typeof v === "number" && v > 1 ? MARK : v)),
          ),
      ],
    );
  }
cases.push(
  [
    "a report of one empty window",
    () => {
      const p = base(false, "file");
      p.report.windows = [{}];
      return JSON.stringify(p);
    },
  ],
  [
    "a scope naming a window that is not there",
    () => {
      const p = base(false, "window");
      p.scope.windowId = 999_999;
      return JSON.stringify(p);
    },
  ],
  [
    "many empty windows",
    () => {
      const p = base(false, "file");
      p.report.windows = Array.from(
        { length: 20_000 },
        () => p.report.windows[0],
      );
      return JSON.stringify(p);
    },
  ],
);

// Encrypted under the test's own key, as an attacker would, and opened through the viewer's own path.
async function opened(text: string) {
  // encodeShare writes its payload with JSON.stringify; here that call gives the crafted text instead.
  const spy = vi.spyOn(JSON, "stringify").mockImplementationOnce(() => text);
  const { blob, key: keyText } = await encodeShare({} as SharePayload);
  spy.mockRestore();
  return openShare("30-AAAAAAAAAAAAAAAAAAAAAA", keyText, {
    fetchShare: async () => ({ blob, createdAt: 0, expiresAt: 0 }),
  });
}

async function render(text: string) {
  const result = await opened(text);
  const viewer = result.ok
    ? { status: "ready" as const, share: result }
    : { status: "error" as const, problem: result.problem };
  const parts = [h(ShareHome, { state: viewer })];
  if (result.ok) {
    const shared = shareEntry(result.payload).report;
    const fights = listFights(
      groupFiles([shared]),
      firstPullOf(result.payload),
    );
    const label = (n: number) => shared?.names[n] ?? `Player ${n}`;
    parts.push(
      h(SessionView, { fights, files: [""], idle: 0, labelIn: () => label }),
    );
    for (const f of fights)
      for (const p of f.pulls) {
        const props = {
          window: p.window as FileWindow,
          fight: f,
          fights,
          label,
        };
        parts.push(h(PullView, props));
        for (const row of p.window.rows)
          parts.push(h(PullView, { ...props, person: row.player }));
      }
  }
  const app = createSSRApp({ render: () => parts });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  app.config.warnHandler = () => {};
  return { html: await renderToString(app) };
}

test.each(cases)(
  "a crafted share cannot run markup, pollute prototypes or hang the page: %s",
  async (name, make) => {
    const before = Object.getOwnPropertyNames(Object.prototype).join();
    const started = performance.now();
    let html = "";
    try {
      ({ html } = await render(make()));
    } catch (error) {
      // A payload the pages cannot draw may fail, but only as an error object, never by running anything.
      expect(error).toBeInstanceOf(Error);
      expect(error).not.toBeInstanceOf(ShareError);
    }
    expect(performance.now() - started).toBeLessThan(10_000);
    expect((globalThis as { pwned?: unknown }).pwned).toBeUndefined();
    expect(({} as { pwned?: unknown }).pwned).toBeUndefined();
    expect(Object.getOwnPropertyNames(Object.prototype).join()).toBe(before);
    // The marker shows only as text: escaped in text and attributes alike.
    expect(html).not.toMatch(/<mneme-pwn|<script/i);
    // Positive control: shown text with the marker renders, escaped.
    if (name.startsWith("markup in shown text"))
      expect(html).toContain("&lt;mneme-pwn");
  },
  60_000,
);
