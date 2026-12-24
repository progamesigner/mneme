import { expect, test } from "vitest";
import { computed, createSSRApp, defineComponent, h, provide } from "vue";
import { renderToString } from "vue/server-renderer";
import { createI18n } from "vue-i18n";
import { SHOW_NAMES, TIME_OF_DAY } from "../format";
import en from "../locales/en.json";
import { buildReport, type FileWindow } from "../report";
import { syntheticLog } from "../synthetic-log";
import { killingBlow } from "../timeline";
import { PULL } from "./context";
import EventList from "./EventList.vue";

const report = buildReport([new TextEncoder().encode(syntheticLog())]);
const window = report.windows.find(
  (w) => w.status === "summary" && w.revives.length > 0,
) as FileWindow;

async function rows(props: Record<string, unknown> = {}, shown = window) {
  const Page = defineComponent(() => {
    provide(PULL, {
      window: computed(() => shown),
      label: (n: number) => `Player ${n}`,
      review: () => {},
      showDeath: () => {},
      openPerson: () => {},
    });
    return () => h(EventList, props);
  });
  const app = createSSRApp(Page);
  app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
  app.provide(TIME_OF_DAY, () => true);
  app.provide(SHOW_NAMES, () => true);
  const html = await renderToString(app);
  return [...html.matchAll(/<li class="(\w+)"[^>]*>([\s\S]*?)<\/li>/g)].map(
    ([, kind, body]) => ({
      kind,
      body,
      text: (body ?? "")
        .replace(/<[^>]*>/g, " ")
        .replace(/\s+/g, " ")
        .trim(),
    }),
  );
}

test("a revive has its own row after its death: who raised them and how long they were down", async () => {
  const all = await rows();
  const revive = window.revives[0];
  const death = all.find((r) => r.kind === "death");
  const raised = all.find((r) => r.kind === "revive");
  expect(death?.text).toMatch(/Player \d+ · \S+ died/);
  expect(death?.text).not.toMatch(/revived/i);
  expect(death?.text).toContain(en.event.recap);
  const down = window.deaths.findLast(
    (d) => d.player === revive?.player && d.offsetMs <= (revive?.offsetMs ?? 0),
  );
  const s = (((revive?.offsetMs ?? 0) - (down?.offsetMs ?? 0)) / 1000).toFixed(
    1,
  );
  expect(raised?.text).toContain(`Player ${revive?.player} revived`);
  expect(raised?.text).toContain(`raised by Player ${revive?.raiser}`);
  expect(raised?.text).toContain(`down ${s} s`);
  expect(raised?.body).toContain("event-mark revive");
  expect(all.findIndex((r) => r.kind === "revive")).toBeGreaterThan(
    all.findIndex((r) => r.kind === "death"),
  );
});

test("each kind of event has its mark, and downtime says it is not counted in GCD", async () => {
  const all = await rows();
  const kinds = new Set(all.map((r) => r.kind));
  expect(kinds).toContain("raidwide");
  for (const r of all) expect(r.body).toContain("event-mark");
  const downtime = all.find((r) => r.kind === "downtime");
  if (window.downtime.length) expect(downtime?.text).toContain(en.event.noGcd);
  const raid = all.find((r) => r.kind === "raidwide");
  expect(raid?.text).toMatch(/hit \d+/);
});

test("a member's own list has only their deaths and revives", async () => {
  const player = window.revives[0]?.player;
  const own = await rows({ player });
  expect(own.map((r) => r.kind).sort()).toEqual(
    [
      ...window.deaths.filter((d) => d.player === player).map(() => "death"),
      ...window.revives.filter((r) => r.player === player).map(() => "revive"),
    ].sort(),
  );
});

test("a wipe attack is its own kind of raidwide row: its tag and mark, no mitigation verdict", async () => {
  const wipes = window.raidwides.filter((r) => r.wipe);
  expect(wipes.length).toBeGreaterThan(0);
  const raids = (await rows()).filter((r) => r.kind === "raidwide");
  const marked = raids.filter((r) => r.text.includes(en.raidwide.wipe));
  expect(marked).toHaveLength(wipes.length);
  for (const r of marked) {
    expect(r.body).toMatch(/event-mark[^"]*\bwipe\b/);
    expect(r.text).not.toContain(en.raidwide.bare);
  }
});

test("a death row gives the HP before the killing blow as a share of max HP, or as HP when max HP is unknown", async () => {
  const i = window.deaths.findIndex((d) => {
    const b = killingBlow(d);
    return b?.hp !== undefined && b.maxHp;
  });
  const b = killingBlow(window.deaths[i] ?? { recap: [] });
  expect(b?.maxHp).toBeTruthy();
  const hp = en.event.blowHp.replace("{hp}", (b?.hp ?? 0).toLocaleString("en"));
  const share = `${Math.round(((b?.hp ?? 0) / (b?.maxHp ?? 1)) * 100)}%`;
  const deathRows = async (shown: FileWindow) =>
    (await rows({}, shown)).filter((r) => r.kind === "death");
  const row = (await deathRows(window))[i];
  expect(row?.text).toContain(en.event.blowShare.replace("{p}", share));
  expect(row?.text).not.toContain(hp);
  // Without max HP, the same row falls back to the HP number.
  const bare = {
    ...window,
    deaths: window.deaths.map((d) => ({
      ...d,
      recap: d.recap.map((e) => ({ ...e, maxHp: undefined })),
    })),
  } as FileWindow;
  expect((await deathRows(bare))[i]?.text).toContain(hp);
});

// Eight members hit; party mitigation (half or more) has a ring, personal mitigation sits in one group at the end.
const target = (player: number, mitigation: number[]) => ({
  player,
  damage: 1000,
  left: 0.8,
  mitigation,
});
const members = [1, 2, 3, 4, 5, 6, 7, 8];
const raid = (over: Partial<FileWindow["raidwides"][number]>) => ({
  offsetMs: 5000,
  actionId: 1,
  action: "Blast",
  hit: 8,
  damage: 8000,
  lowest: 0.7,
  unmitigated: false,
  coverage: [],
  ...over,
});
const covered = {
  ...window,
  deaths: [],
  revives: [],
  phases: [],
  downtime: [],
  raidwides: [
    raid({
      coverage: [
        { id: 2618, name: "Kerachole", kind: "t", count: 8 },
        { id: 2609, name: "Eukrasian Prognosis", kind: "s", count: 7 },
        { id: 1195, name: "Feint", kind: "d", count: 8 },
        { id: 299, name: "Sacred Soil", kind: "t", count: 3 },
        { id: 1191, name: "Rampart", kind: "t", count: 1 },
      ],
      targets: members.map((p) =>
        target(p, [
          2618,
          ...(p === 8 ? [] : [2609]),
          ...(p <= 3 ? [299] : []),
          ...(p === 1 ? [1191] : []),
        ]),
      ),
    }),
    raid({
      offsetMs: 9000,
      unmitigated: true,
      coverage: [{ id: 864, name: "Dark Force", kind: "t", count: 1 }],
      targets: members.map((p) => target(p, p === 2 ? [864] : [])),
    }),
    raid({
      offsetMs: 12000,
      coverage: [
        { id: 2609, name: "Eukrasian Prognosis", kind: "s", count: 6 },
        { id: 1191, name: "Rampart", kind: "t", count: 1 },
      ],
    }),
  ],
} as FileWindow;
const tip = (body: string, label: string) => {
  const at = body.indexOf(`aria-label="${label}"`);
  const open = body.indexOf(">", body.indexOf('popover class="tip"', at)) + 1;
  return (body.slice(open, body.indexOf("</div>", open)) ?? "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
};

test("party mitigation is a ring with its icon and name, the count only when someone lacked it", async () => {
  const [first] = (await rows({}, covered)).filter(
    (r) => r.kind === "raidwide",
  );
  const body = first?.body ?? "";
  const party = [
    ...body.matchAll(/<span class="mit party(?: [^"]*)?"[\s\S]*?<\/button>/g),
  ].map((m) => m[0]);
  expect(party).toHaveLength(3);
  for (const p of party) {
    expect(p).toMatch(/class="ring(?: [^"]*)?"/);
    expect(p).toMatch(
      /class="icon(?: [^"]*)?"[^>]*aria-hidden="true"[\s\S]*<img/,
    );
    expect(p).toMatch(
      /<span class="ring-wrap(?: [^"]*)?"[^>]*aria-hidden="true"/,
    );
  }
  expect(party[0]).toContain('aria-label="Kerachole 8/8"');
  expect(party[0]).toMatch(/class="visually-hidden(?: [^"]*)?"[^>]*>8\/8</);
  expect(party[1]).toContain('aria-label="Eukrasian Prognosis 7/8"');
  expect(party[1]).toMatch(/class="miss(?: [^"]*)?"[^>]*>7\/8</);
  expect(party[2]).toContain('aria-label="Feint 8/8"');
  expect(tip(body, "Kerachole 8/8")).toBe(
    `Kerachole 8/8 ${en.raidwide.allHad}`,
  );
  expect(tip(body, "Eukrasian Prognosis 7/8")).toBe(
    `Eukrasian Prognosis 7/8 ${en.raidwide.without.replace("{names}", "Player 8")}`,
  );
});

test("personal mitigation is one group at the end that lists who had each", async () => {
  const [first, bare, old] = (await rows({}, covered)).filter(
    (r) => r.kind === "raidwide",
  );
  const body = first?.body ?? "";
  expect(body.match(/class="mit personal(?: [^"]*)?"/g)).toHaveLength(1);
  expect(body.lastIndexOf('class="mit party"')).toBeLessThan(
    body.search(/class="mit personal(?: [^"]*)?"/),
  );
  const label = `${en.raidwide.personal}${en.dotSep}Sacred Soil 3/8${en.listSep}Rampart 1/8`;
  expect(body).toContain(`aria-label="${label}"`);
  expect(tip(body, label)).toBe(
    `${en.raidwide.personal} ${en.raidwide.had.replace("{name}", "Sacred Soil").replace("{names}", "Player 1, Player 2, Player 3")} ${en.raidwide.had.replace("{name}", "Rampart").replace("{names}", "Player 1")}`,
  );
  // Unmitigated keeps its tag, then the personal group; an icon the data lacks shows the name's first letter.
  expect(bare?.text).toContain(en.raidwide.bare);
  expect(bare?.body).toMatch(/class="mit personal(?: [^"]*)?"/);
  expect(bare?.body).toMatch(
    /class="icon [^"]*\bletter\b[^"]*"[^>]*>(<!--[^>]*-->)?D/,
  );
  // A report without targets gives names and counts, no guesses at who.
  const oldLabel = `${en.raidwide.personal}${en.dotSep}Rampart 1/8`;
  expect(tip(old?.body ?? "", oldLabel)).toBe(
    `${en.raidwide.personal} Rampart 1/8`,
  );
  expect(tip(old?.body ?? "", "Eukrasian Prognosis 6/8")).toBe(
    "Eukrasian Prognosis 6/8",
  );
});

test("a raidwide row gives the average damage per member hit, short from a million, wipe attacks too", async () => {
  const shown = {
    ...covered,
    raidwides: [
      raid({ hit: 8, damage: 8 * 85000 + 3 }),
      raid({ offsetMs: 9000, hit: 8, damage: 8 * 2_500_000, wipe: true }),
    ],
  };
  const [plain, wipe] = (await rows({}, shown)).filter(
    (r) => r.kind === "raidwide",
  );
  expect(plain?.text).toContain(`${en.events.average} 85,000`);
  expect(wipe?.text).toContain(`${en.events.average} 2.5M`);
  expect(wipe?.text).toContain("2,500,000");
});

test("lowest HP under 30% is marked bad and bold, never on a wipe attack", async () => {
  const shown = {
    ...covered,
    raidwides: [
      raid({ lowest: 0.29 }),
      raid({ offsetMs: 6000, lowest: 0.3 }),
      raid({ offsetMs: 7000, lowest: 0.1, wipe: true }),
    ],
  };
  const [low, edge, wipe] = (await rows({}, shown)).filter(
    (r) => r.kind === "raidwide",
  );
  expect(low?.body).toMatch(/class="low(?: [^"]*)?"[^>]*>[^<]*29%/);
  expect(edge?.body).not.toMatch(/class="low(?: [^"]*)?"/);
  expect(wipe?.body).not.toMatch(/class="low(?: [^"]*)?"/);
});

test("with only raidwides chosen and none in the pull, the list says so; a stretch keeps its own note", async () => {
  const none = { ...covered, raidwides: [] };
  const note = async (props: Record<string, unknown>) => {
    const Page = defineComponent(() => {
      provide(PULL, {
        window: computed(() => none),
        label: (n: number) => `Player ${n}`,
        review: () => {},
        showDeath: () => {},
        openPerson: () => {},
      });
      return () => h(EventList, props);
    });
    const app = createSSRApp(Page);
    app.use(createI18n({ legacy: false, locale: "en", messages: { en } }));
    app.provide(TIME_OF_DAY, () => true);
    app.provide(SHOW_NAMES, () => true);
    return (await renderToString(app)).replace(/<[^>]*>/g, "").trim();
  };
  expect(await note({ filters: ["raid"] })).toBe(en.events.noRaidwide);
  expect(await note({ filters: ["raid"], range: [0, 1000] })).toBe(
    en.events.noneInRange,
  );
  expect(await note({ filters: ["raid", "death"] })).toBe(en.events.none);
});
