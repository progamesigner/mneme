import { expect, test } from "vitest";
import { random, randomLog } from "../../../packages/source-act/src/random-log";
import { ANALYSIS_VERSION } from "./analysis-version";
import { buildReport, type Report } from "./report";
import { syntheticLog } from "./synthetic-log";

// buildReport's JSON for the logs below, as of ANALYSIS_VERSION. A saved report says which version made it, so a
// change to that JSON needs a new version, or old saved reports would pass for current ones.
const PINNED = {
  version: 4,
  digest: "f1aa00447480b562bf10adb65342dc145739b617eb5f78d0d39a7d38f90148cc",
};

const SEEDS = 300;

function reports(): Report[] {
  const out = [buildReport([new TextEncoder().encode(syntheticLog())])];
  for (let seed = 1; seed <= SEEDS; seed++)
    out.push(buildReport([randomLog(random(seed))]));
  return out;
}

// SHA-256 of the JSON, with undefined kept apart from a missing key or null.
async function digestOf(value: unknown): Promise<string> {
  const text = JSON.stringify(value, (_, v) =>
    v === undefined ? "\u0000undefined" : v,
  );
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(text),
  );
  return [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

const all = reports();

test("the logs reach every part of the report", () => {
  const windows = all.flatMap((r) => r.windows);
  const rows = windows.flatMap((w) => w.rows);
  const count = (n: number, what: string) =>
    expect(n, `no ${what} in the pinned logs`).toBeGreaterThan(0);
  count(all.filter((r) => (r.diagnostics ?? 0) > 0).length, "diagnostics");
  count(all.filter((r) => Object.keys(r.names).length > 0).length, "names");
  for (const status of ["summary", "no-skill-data", "invalid"])
    count(windows.filter((w) => w.status === status).length, status);
  for (const outcome of ["clear", "wipe", "unknown"])
    count(windows.filter((w) => w.outcome === outcome).length, outcome);
  count(windows.filter((w) => w.zone).length, "zones");
  count(windows.filter((w) => w.progress?.curve).length, "progress");
  count(windows.filter((w) => w.series).length, "series");
  count(windows.filter((w) => w.hot > 0).length, "HoT");
  count(windows.filter((w) => w.givenOutside > 0).length, "givenOutside");
  for (const key of [
    "partyBuffs",
    "mergedBuffs",
    "deaths",
    "revives",
    "enemyCasts",
    "buffBands",
    "downtime",
    "downtimeLikely",
    "raidwides",
    "enemyDeaths",
  ] as const)
    count(windows.filter((w) => w[key].length > 0).length, key);
  count(
    windows.flatMap((w) => w.raidwides).filter((r) => r.wipe).length,
    "wipe attacks",
  );
  count(
    windows.flatMap((w) => w.deaths).filter((d) => d.recap.length).length,
    "recaps",
  );
  count(
    windows.flatMap((w) => w.deaths).filter((d) => d.afterEnd).length,
    "after-end deaths",
  );
  count(
    windows.flatMap((w) => w.revives).filter((r) => r.raiser).length,
    "raisers",
  );
  const owned = windows.flatMap((w) => [
    ...w.enemyCasts.map((c) => c.owner),
    ...w.deaths.flatMap((d) =>
      [d.source, ...d.recap.map((e) => e.source)].map((s) =>
        s.kind === "enemy" ? s.owner : undefined,
      ),
    ),
  ]);
  count(owned.filter((o) => o?.custom === true).length, "custom-named NPCs");
  count(owned.filter((o) => o?.custom === false).length, "pets");
  count(
    rows.filter((r) => r.level !== undefined && r.level < 100).length,
    "synced rows",
  );
  for (const key of [
    "effects",
    "heals",
    "skills",
    "statusEvents",
    "cancels",
  ] as const)
    count(rows.filter((r) => r[key].length > 0).length, key);
  for (const key of [
    "taken",
    "healing",
    "overheal",
    "external",
    "given",
    "single",
  ] as const)
    count(rows.filter((r) => r[key] > 0).length, key);
  const skills = rows.flatMap((r) => r.skills);
  count(skills.filter((s) => s.pet).length, "pet skills");
  count(skills.filter((s) => s.recastMs !== undefined).length, "recasts");
  count(skills.filter((s) => s.castMs.some((c) => c > 0)).length, "cast bars");
  count(skills.filter((s) => s.combo.some(Boolean)).length, "combos");
});

test("a change to the report comes with a new ANALYSIS_VERSION", async () => {
  const digest = await digestOf(all);
  if (ANALYSIS_VERSION === PINNED.version)
    expect(
      digest,
      `buildReport's JSON changed. If that is meant, raise ANALYSIS_VERSION in analysis-version.ts to ${PINNED.version + 1} and set PINNED in this file to { version: ${PINNED.version + 1}, digest: "${digest}" }.`,
    ).toBe(PINNED.digest);
  else
    expect(
      PINNED,
      `ANALYSIS_VERSION is ${ANALYSIS_VERSION}: set PINNED in this file to { version: ${ANALYSIS_VERSION}, digest: "${digest}" }.`,
    ).toEqual({ version: ANALYSIS_VERSION, digest });
});
