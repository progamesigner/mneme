import { expect, test, vi } from "vitest";
import { createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { random, randomLog } from "../../../packages/source-act/src/random-log";
import FightsView from "./FightsView.vue";
import { SHOW_NAMES, TIME_OF_DAY } from "./format";
import en from "./locales/en.json";
import PullView from "./PullView.vue";
import { reportAt } from "./patch";
import { buildReport, type FileWindow, groupFiles } from "./report";
import ShareHome from "./ShareHome.vue";
import {
  encodeShare,
  parsePayload,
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
const base = (names: boolean, kind: "file" | "window", version = "") =>
  JSON.parse(
    payloadText(
      sharePayload(
        report,
        kind === "file" ? { kind } : { kind, windowId: pull?.windowId ?? 0 },
        names,
        undefined,
        undefined,
        version,
      ),
    ),
  );

const MARK = `"'><mneme-pwn onerror=globalThis.pwned=1></mneme-pwn><script>globalThis.pwned=1</script>`;
// Values the code branches on rather than shows.
const SWITCHES = new Set([
  "kind",
  "status",
  "outcome",
  "group",
  "gameVersion",
  "$",
]);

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
  "own",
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
const kinds = [
  ["file", ""],
  ["window", ""],
  // Format 2: the pages rework the report for the version first.
  ["file", "7.5"],
] as const;
for (const names of [true, false])
  for (const [kind, version] of kinds) {
    const at = `${kind}${version && ` ${version}`}, names ${names}`;
    const p = () => base(names, kind, version);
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

// The report as the page shows it: by the rules of the share's game version.
const shownReport = (payload: SharePayload) => {
  const { report: read, version } = shareEntry(payload);
  return read && reportAt(read, version);
};

// Encrypted under the test's own key, as an attacker would, and opened through the viewer's own path.
async function opened(text: string) {
  // encodeShare writes its payload with JSON.stringify; here that call gives the crafted text instead.
  const spy = vi.spyOn(JSON, "stringify").mockImplementationOnce(() => text);
  const { blob, key: keyText } = await encodeShare({
    format: text.startsWith('{"format":2') ? 2 : 1,
  } as SharePayload);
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
  const parts = [h(ShareHome, { state: viewer, link: "" })];
  if (result.ok) {
    const shared = shownReport(result.payload);
    const fights = listFights(
      groupFiles([shared]),
      firstPullOf(result.payload),
    );
    const label = (n: number) => shared?.names[n] ?? `Player ${n}`;
    parts.push(
      h(FightsView, { fights, title: "", idle: 0, support: () => undefined }),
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

// Bounds on what a share may hold, so a crafted one cannot make the pages slow: the most items in a list under each
// key, then the other limits. Each is many times what real logs reach and above what random-log.ts generates.
const ITEMS: [string, number][] = [
  ["windows", 1_000],
  ["rows", 500],
  ["players", 500],
  ["skills", 1_000],
  ["effects", 1_000],
  ["times", 20_000],
  ["starts", 20_000],
  ["castMs", 20_000],
  ["combo", 20_000],
  ["hit", 20_000],
  ["bonusPercent", 20_000],
  ["mp", 20_000],
  ["enemies", 20_000],
  ["heals", 20_000],
  ["enemyCasts", 20_000],
  ["statusEvents", 50_000],
  ["spans", 10_000],
  ["own", 10_000],
  ["cancels", 5_000],
  ["raidwides", 5_000],
  ["enemyDeaths", 5_000],
  ["downtime", 5_000],
  ["downtimeLikely", 5_000],
  ["deaths", 1_000],
  ["recap", 1_000],
  ["revives", 1_000],
  ["coverage", 500],
  ["targets", 500],
  ["mitigation", 500],
  ["open", 500],
  ["partyBuffs", 500],
  ["mergedBuffs", 500],
  ["buffBands", 500],
  ["buffs", 500],
  ["curve", 400_000],
  ["total", 400_000],
  ["buckets", 400_000],
];
const INNER_ITEMS = 500;
const TEXT = 1_000;
const KEYS = 20_000;
const DEPTH = 12;
const WINDOW_VALUES = 2_000_000;
const NUMBER = 1e12;
const CHARGES = 100;

// A payload as JSON.parse gives it, to take apart freely.
type Payload = ReturnType<typeof base>;
// A synthetic file share whose first pull has one of each list the synthetic log leaves empty.
const full = (): Payload => {
  const p = base(true, "file");
  p.report.windows[0].downtimeLikely = [
    { fromMs: 0, toMs: 1_000, open: ["Striking Dummy"] },
  ];
  p.report.windows[0].raidwides[0].targets[0].mitigation = [0xa3a];
  p.report.windows[0].rows[0].effects[0].own = [[0, 1_000]];
  return p;
};
// The first array with items under key, at any depth, or undefined.
const arrayAt = (value: Json, key: string): Payload[] | undefined => {
  if (Array.isArray(value)) {
    for (const v of value) {
      const found = arrayAt(v, key);
      if (found) return found;
    }
    return undefined;
  }
  if (value === null || typeof value !== "object") return undefined;
  for (const [k, v] of Object.entries(value)) {
    if (k === key && Array.isArray(v) && v.length > 0) return v;
    const found = arrayAt(v, key);
    if (found) return found;
  }
  return undefined;
};
// Sets the first array under key to n items, copies of its first, which keep their own lists.
const grow = (p: Payload, key: string, n: number) => {
  const list = arrayAt(p.report, key);
  if (!list?.length) throw new Error(`the synthetic share has no ${key} list`);
  const [first] = list;
  list.length = 0;
  for (let i = 0; i < n; i++) list.push(first);
  return p;
};
const values = (value: Json): number =>
  Array.isArray(value)
    ? value.reduce((s: number, v) => s + values(v), 0)
    : value !== null && typeof value === "object"
      ? Object.values(value).reduce((s: number, v) => s + values(v), 0)
      : 1;
// The first pull with exactly n values: its team series is lengthened, then each member's.
const windowValues = (p: Payload, n: number) => {
  const w = p.report.windows[0];
  let missing = n - values(w);
  for (const list of [
    w.series.total,
    ...w.series.players.map((q: Payload) => q.buckets),
  ]) {
    while (missing > 0 && list.length < 400_000) {
      list.push(0);
      missing--;
    }
  }
  if (missing !== 0 || values(w) !== n) throw new Error("cannot reach n");
  return p;
};
const nested = (depth: number): Json =>
  depth === 0 ? 0 : { [`d${depth}`]: nested(depth - 1) };

type Bound = [string, (p: Payload, n: number) => Payload, number];
const bounds: Bound[] = [
  ...ITEMS.map(
    ([key, n]): Bound => [`${key} items`, (p, m) => grow(p, key, m), n],
  ),
  [
    "items in an array inside an array",
    (p, n) => {
      const span = arrayAt(p.report, "spans")?.[0];
      for (let i = 2; i < n; i++) span.push(0);
      return p;
    },
    INNER_ITEMS,
  ],
  [
    "characters in a name",
    (p, n) => {
      p.report.windows[0].zone = { id: 1, name: "x".repeat(n) };
      return p;
    },
    TEXT,
  ],
  [
    "characters in a key",
    (p, n) => {
      p.report["x".repeat(n)] = 0;
      return p;
    },
    TEXT,
  ],
  [
    "characters in the app version",
    (p, n) => {
      p.appVersion = "x".repeat(n);
      return p;
    },
    TEXT,
  ],
  [
    "keys in the names table",
    (p, n) => {
      p.report.names = Object.fromEntries(
        Array.from({ length: n }, (_, i) => [i + 1, "N"]),
      );
      return p;
    },
    KEYS,
  ],
  [
    "nesting below a pull",
    (p, n) => {
      p.report.windows[0].extra = nested(n);
      return p;
    },
    DEPTH,
  ],
  ["values in one pull", windowValues, WINDOW_VALUES],
  [
    "damage",
    (p, n) => {
      p.report.windows[0].damage = n;
      return p;
    },
    NUMBER,
  ],
  [
    "negative healing",
    (p, n) => {
      p.report.windows[0].rows[0].healing = -n;
      return p;
    },
    NUMBER,
  ],
  [
    "a pull's clock time",
    (p, n) => {
      p.report.windows[0].startMs = n;
      return p;
    },
    8.64e15,
  ],
  [
    "skill charges",
    (p, n) => {
      const [skill] = arrayAt(p.report, "skills") ?? [];
      skill.charges = n;
      return p;
    },
    CHARGES,
  ],
];

const parsed = (p: Payload) => parsePayload(JSON.stringify(p));
const refused = (p: Payload) => {
  try {
    parsed(p);
  } catch (error) {
    return error instanceof ShareError && error.kind === "damaged";
  }
  return false;
};
// The next number past n that a bound refuses: one more for counts, a little more for fractional limits.
const past = (n: number) =>
  Number.isInteger(n) && n < 1e9 ? n + 1 : n * 1.000001;

test.each(bounds)(
  "a share at the bound for %s opens, and one past it is damaged",
  (_, make, n) => {
    expect(() => parsed(make(full(), n))).not.toThrow();
    expect(refused(make(full(), past(n)))).toBe(true);
  },
  60_000,
);

test("every list a report holds has its own bound", () => {
  const listed = new Set(ITEMS.map(([key]) => key));
  const keys = new Set<string>();
  const collect = (value: Json, key: string, inside: boolean) => {
    if (Array.isArray(value)) {
      if (!inside) keys.add(key);
      for (const v of value) collect(v, key, true);
    } else if (value !== null && typeof value === "object")
      for (const [k, v] of Object.entries(value)) collect(v, k, false);
  };
  collect(full().report, "", false);
  for (let seed = 0; seed < 40; seed++)
    collect(
      JSON.parse(
        payloadText(
          sharePayload(
            buildReport([randomLog(random(seed))]),
            { kind: "file" },
            true,
          ),
        ),
      ).report,
      "",
      false,
    );
  expect([...keys].filter((k) => !listed.has(k))).toEqual([]);
});

// The pages a viewer opens one at a time: the landing page, the overview of every pull, the first pull, and its member
// with the most data.
async function pages(text: string) {
  const result = await opened(text);
  if (!result.ok) throw new Error(`refused: ${result.problem}`);
  const shared = shownReport(result.payload);
  const fights = listFights(groupFiles([shared]), firstPullOf(result.payload));
  const label = (n: number) => shared?.names[n] ?? `Player ${n}`;
  const parts = [
    h(ShareHome, {
      state: { status: "ready" as const, share: result },
      link: "",
    }),
    h(FightsView, { fights, title: "", idle: 0, support: () => undefined }),
  ];
  const fight = fights[0];
  const window = fight?.pulls[0]?.window as FileWindow | undefined;
  if (fight && window) {
    const props = { window, fight, fights, label };
    const person = [...window.rows].sort((a, b) => values(b) - values(a))[0]
      ?.player;
    parts.push(h(PullView, props), h(PullView, { ...props, person }));
  }
  const app = createSSRApp({ render: () => parts });
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  app.config.warnHandler = () => {};
  return renderToString(app);
}

// The largest shares the bounds accept, each spending them on what costs the pages the most work.
const SLOW_MS = 10_000;
const worst: [string, () => Payload][] = [
  ["the most pulls", () => grow(full(), "windows", 1_000)],
  ["the most members", () => grow(full(), "rows", 500)],
  [
    "the most status changes a pull holds",
    () => {
      const p = full();
      const w = p.report.windows[0];
      const event = arrayAt(w, "statusEvents")?.[0];
      for (const row of w.rows)
        row.statusEvents = Array.from(
          { length: Math.min(50_000, WINDOW_VALUES / 8 / w.rows.length) },
          () => event,
        );
      return p;
    },
  ],
  [
    "the most casts a pull holds",
    () => {
      const p = full();
      const row = p.report.windows[0].rows[0];
      const [skill] = row.skills;
      const lists = [
        "times",
        "starts",
        "castMs",
        "combo",
        "hit",
        "bonusPercent",
        "mp",
        "enemies",
      ];
      const one = Object.fromEntries(
        lists.map((k) => [
          k,
          Array.from({ length: 20_000 }, () => skill[k]?.[0]),
        ]),
      );
      row.skills = Array.from({ length: 10 }, (_, i) => ({
        ...skill,
        actionId: skill.actionId + i,
        ...one,
      }));
      return p;
    },
  ],
  [
    "the most raidwides against the most spells of Confession, by 7.5 rules",
    () => {
      const p = base(false, "file", "7.5");
      const window = p.report.windows[0];
      const [raidwide] = window.raidwides;
      const effect = {
        effectId: 1219,
        name: "",
        share: 0,
        party: false,
        spans: Array.from({ length: 10_000 }, (_, i) => [i * 2, i * 2 + 1]),
      };
      const [first] = window.rows;
      window.rows = Array.from({ length: 50 }, (_, i) => ({
        ...first,
        player: i + 1,
        effects: [effect],
      }));
      const target = { player: 1, mitigation: [] };
      window.raidwides = Array.from({ length: 700 }, () => ({
        ...raidwide,
        offsetMs: 30_000,
        targets: Array.from({ length: 500 }, (_, i) => ({
          ...target,
          player: (i % 50) + 1,
        })),
      }));
      return p;
    },
  ],
  [
    "the longest series and HP curve",
    () => {
      const p = full();
      grow(p, "curve", 400_000);
      return windowValues(p, WINDOW_VALUES);
    },
  ],
];

test.each(worst)(
  `the largest share the bounds accept opens within ${SLOW_MS / 1000} s: %s`,
  async (_, make) => {
    const text = JSON.stringify(make());
    const started = performance.now();
    await pages(text);
    expect(performance.now() - started).toBeLessThan(SLOW_MS);
  },
  120_000,
);
