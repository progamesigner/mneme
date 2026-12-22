import { expect, test } from "vitest";
import { type BatchFile, readBatch, type WorkerMessage } from "./read-batch";
import {
  type ActorReport,
  buildActorReport,
  type DeathSource,
  numberReport,
  type Report,
} from "./report";
import { syntheticLog } from "./synthetic-log";

// Seeded random logs whose players overlap between files: rows, heals on players with and without a row, deaths
// by enemies, nobody and other players, the hits and heals before a death, Raises and names of idle players.
function random(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const T = (s: number) =>
  `2026-12-13T${String(10 + Math.floor(s / 3600)).padStart(2, "0")}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}.0000000+08:00`;
const combatant = (id: string, job: number) =>
  `03|${T(0)}|${id}|N${id}|${job.toString(16)}|64|0000|FBF|World|0|0|100|100|10000|10000|||1.5|2.5|3.5|0.5|c\n`;
const combat = (s: number, on: boolean) => `260|${T(s)}|${+on}|${+on}|1|1|c\n`;
const ability = (
  s: number,
  src: string,
  target: string,
  flags: string,
  amount: number,
) => {
  const tail = Array<string>(30).fill("0");
  [tail[0], tail[1]] = ["50000", "100000"];
  tail[22] = "1";
  tail[23] = "00";
  const pairs = [flags, `${amount.toString(16)}0000`, ...Array(14).fill("0")];
  return `21|${T(s)}|${src}|Caster|7|Ability|${target}|Name|${[...pairs, ...tail].join("|")}|c\n`;
};
const death = (s: number, target: string, source: string) =>
  `25|${T(s)}|${target}|Name|${source}|${source === "E0000000" ? "" : "Who"}|c\n`;
const status = (s: number, effect: string, source: string, target: string) =>
  `26|${T(s)}|${effect}|E|5.00|${source}|S|${target}|P|00|1|1|c\n`;

const POOL = Array.from({ length: 9 }, (_, i) =>
  (0x10000001 + i * 0x1111).toString(16).toUpperCase(),
);
const BOSS = "40001299";

function log(rand: () => number, start: number) {
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(rand() * list.length)] as T;
  const present = POOL.filter(() => rand() < 0.7);
  const party = present.filter(() => rand() < 0.6);
  if (party.length === 0) party.push(pick(POOL));
  const lines = present.map((id) => combatant(id, pick([0x13, 0x15, 0x18])));
  let s = start;
  for (let fight = 0; fight < 1 + Math.floor(rand() * 3); fight++) {
    lines.push(combat(s, true));
    for (let k = 0; k < 4 + Math.floor(rand() * 10); k++) {
      s += 1;
      const roll = rand();
      const who = pick(party);
      if (roll < 0.4) lines.push(ability(s, who, BOSS, "3", 1000 + k));
      else if (roll < 0.6)
        lines.push(ability(s, who, pick(POOL), "4", 500 + k));
      else if (roll < 0.7)
        lines.push(ability(s, BOSS, pick(present), "3", 2000));
      else if (roll < 0.85) {
        const dead = pick(POOL);
        lines.push(
          death(s, dead, pick([BOSS, "E0000000", pick(POOL), pick(POOL)])),
        );
        if (rand() < 0.5) {
          if (rand() < 0.7) lines.push(status(s + 1, "94", pick(POOL), dead));
          lines.push(status(s + 2, "1A2", "E0000000", dead));
          s += 2;
        }
      }
    }
    s += 2;
    lines.push(combat(s, false));
    // A death a moment after the end belongs to the fight.
    if (rand() < 0.3) lines.push(death(s + 1, pick(POOL), pick(POOL)));
    s += 30;
  }
  return lines.join("");
}

function read(texts: readonly string[], players: [number, number][] = []) {
  const bytes = texts.map((t) => new TextEncoder().encode(t));
  const files: BatchFile[] = bytes.map((b) => ({ size: b.length }));
  const messages: WorkerMessage[] = [];
  readBatch(
    { files, players },
    (file, start, end) =>
      (bytes[files.indexOf(file)] as Uint8Array).slice(start, end),
    (m) => messages.push(m),
    4096,
  );
  return messages.flatMap((m) => (m.type === "done" ? [m] : []));
}

const playerIds = new Set(POOL.map((id) => Number.parseInt(id, 16)));

// Every number in the report, with its path; a player field the numbering missed still holds an actor id.
function* numbers(value: unknown, path = ""): Generator<[string, number]> {
  if (typeof value === "number") yield [path, value];
  else if (value && typeof value === "object")
    for (const [key, child] of Object.entries(value))
      yield* numbers(child, `${path}.${key}`);
}

// Actor and number side by side for every player field, read from the actor report and its numbered report.
function pairs(actors: ActorReport, report: Report) {
  const out: [string, number, number][] = [];
  const source = (kind: string, a: DeathSource, b: DeathSource) => {
    if (a.kind === "player" && b.kind === "player")
      out.push([kind, a.player, b.player]);
    else expect(b).toEqual(a);
  };
  actors.windows.forEach((w, i) => {
    const n = report.windows[i] as Report["windows"][number];
    w.rows.forEach((r, j) => {
      const m = n.rows[j];
      out.push(["row", r.player, m?.player ?? -1]);
      r.heals.forEach((h, k) => {
        out.push(["heal", h.target, m?.heals[k]?.target ?? -1]);
      });
    });
    for (const p of w.series?.players ?? [])
      out.push([
        "series",
        p.player,
        n.series?.players.find((q) => q.buckets === p.buckets)?.player ?? -1,
      ]);
    w.deaths.forEach((d, j) => {
      const m = n.deaths[j];
      out.push(["death", d.player, m?.player ?? -1]);
      if (m) source("killer", d.source, m.source);
      d.recap.forEach((e, k) => {
        const f = m?.recap[k];
        if (f) source("recap", e.source, f.source);
      });
    });
    w.revives.forEach((r, j) => {
      const m = n.revives[j];
      out.push(["revive", r.player, m?.player ?? -1]);
      if (r.raiser !== undefined)
        out.push(["raiser", r.raiser, m?.raiser ?? -1]);
    });
  });
  return out;
}

const SEEDS = Array.from({ length: 60 }, (_, i) => i + 1);

test("opening saved reports one after another gives the same reports and numbers as reading their logs in one batch", () => {
  for (const seed of SEEDS) {
    const rand = random(seed);
    const texts = [log(rand, 0), log(rand, 4000), log(rand, 8000)];
    const batch = read(texts);
    // Each file read on its own, in another visit, as a saved report keeps it.
    const saved = texts.map((t) => read([t])[0]?.actors);
    const players = new Map<number, number>();
    const opened = saved.map((a) => a && numberReport(a, players));
    expect(opened, `seed ${seed}`).toStrictEqual(batch.map((d) => d.report));
    expect([...players]).toEqual(batch.at(-1)?.players);
    // The actor report does not depend on the files read before it.
    expect(batch.map((d) => d.actors)).toStrictEqual(saved);
  }
});

test("a saved report opened after files read in this visit continues their numbers like the next file of a batch", () => {
  for (const seed of SEEDS) {
    const rand = random(seed * 7);
    const [a, b] = [log(rand, 0), log(rand, 4000)];
    const first = read([a]);
    const batch = read([a, b]);
    const players = new Map(first[0]?.players);
    const actors = read([b])[0]?.actors;
    expect(actors && numberReport(actors, players)).toStrictEqual(
      batch[1]?.report,
    );
  }
});

test("numbering misses no player field and never merges or splits players", () => {
  const seen = new Map<string, number>();
  for (const seed of SEEDS) {
    const rand = random(seed * 13);
    const texts = [log(rand, 0), log(rand, 4000), log(rand, 8000)];
    const players = new Map<number, number>(
      rand() < 0.5 ? [[0x10ffffff, 1]] : [],
    );
    for (const actors of texts.map((t) => read([t])[0]?.actors)) {
      if (!actors) continue;
      const report = numberReport(actors, players);
      for (const [path, n] of numbers(report))
        expect(playerIds.has(n), `actor id left at ${path}`).toBe(false);
      const byActor = new Map<number, number>();
      const byNumber = new Map<number, number>();
      for (const [kind, actor, n] of pairs(actors, report)) {
        seen.set(`${kind}:${n === 0 ? "none" : "numbered"}`, 1);
        // Heal targets and series look numbers up with their window, so a player numbered later (by a death) shows
        // 0 there; every other field always has a number.
        if (n === 0) {
          expect(["heal", "series"]).toContain(kind);
          continue;
        }
        expect(players.get(actor), kind).toBe(n);
        expect(byActor.get(actor) ?? n).toBe(n);
        expect(byNumber.get(n) ?? actor).toBe(actor);
        byActor.set(actor, n);
        byNumber.set(n, actor);
      }
      for (const [n, name] of Object.entries(report.names))
        expect(name).toBe(actors.names[byNumberOf(players, Number(n))]);
    }
  }
  // The random logs reached every kind of player field, including heals on players without a number.
  expect([...seen.keys()].sort()).toEqual(
    [
      "death:numbered",
      "heal:none",
      "heal:numbered",
      "killer:numbered",
      "raiser:numbered",
      "recap:numbered",
      "revive:numbered",
      "row:numbered",
      "series:numbered",
    ].sort(),
  );
});

const byNumberOf = (players: Map<number, number>, n: number) =>
  [...players].find(([, m]) => m === n)?.[0] ?? -1;

test("a report saved before raidwides kept their targets opens with the targets still missing", () => {
  const actors = buildActorReport([new TextEncoder().encode(syntheticLog())]);
  const old = JSON.parse(JSON.stringify(actors), (key, value) =>
    key === "targets" && Array.isArray(value) && value[0]?.mitigation
      ? undefined
      : value,
  ) as ActorReport;
  const raidwides = old.windows.flatMap((w) => w.raidwides);
  expect(raidwides.length).toBeGreaterThan(0);
  const report = numberReport(old, new Map());
  for (const r of report.windows.flatMap((w) => w.raidwides))
    expect("targets" in r).toBe(false);
});
