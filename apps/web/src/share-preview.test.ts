import { expect, test } from "vitest";
import { fightMemberNumbers } from "./members";
import { buildReport, groupFiles, type Report } from "./report";
import type { SliceScope } from "./report-slice";
import { sharePayload } from "./share";
import { sharePreview } from "./share-preview";
import { syntheticLog } from "./synthetic-log";
import { listFights } from "./trends";

const encoder = new TextEncoder();
const report = buildReport([encoder.encode(syntheticLog())]);
const pulls = report.windows.filter((w) => w.status === "summary");

// The labels a share's page gives its members, from the report the share holds, as App.vue numbers them there.
function sharedLabels(shared: Report, windowId: number) {
  const fight = listFights(groupFiles([shared])).find((f) =>
    f.pulls.some((p) => p.window.windowId === windowId),
  );
  const numbers = fightMemberNumbers(
    fight?.pulls.map((p) => p.window.rows) ?? [],
    shared.fightNumbers,
  );
  const window = shared.windows.find((w) => w.windowId === windowId);
  return new Map(
    (window?.rows ?? []).map((r) => [
      r.player,
      { number: numbers.get(r.player), name: shared.names[r.player] },
    ]),
  );
}

test("the share dialog's preview names and numbers each member as the shared page will", () => {
  expect(pulls.length).toBeGreaterThan(1);
  for (const pull of pulls) {
    const scopes: SliceScope[] = [
      { kind: "window", windowId: pull.windowId },
      { kind: "file" },
    ];
    for (const scope of scopes)
      for (const names of [false, true]) {
        const preview = sharePreview(report, scope, names, pull.windowId);
        const shared = sharedLabels(
          sharePayload(report, scope, names).report,
          pull.windowId,
        );
        expect(preview.length).toBe(shared.size);
        for (const m of preview) {
          expect(m.number).toBe(shared.get(m.player)?.number);
          expect(m.name).toBe(names ? shared.get(m.player)?.name : undefined);
        }
        if (!names)
          expect(preview.every((m) => m.name === undefined)).toBe(true);
      }
  }
});

test("a pull's numbers in the preview are the ones its fight gives it, not the pull's own order", () => {
  // The second pull alone would number its members by itself; the share carries the fight's numbers.
  const last = pulls.at(-1);
  if (!last) throw Error("no pull");
  const one = sharePreview(
    report,
    { kind: "window", windowId: last.windowId },
    false,
    last.windowId,
  );
  const all = sharePreview(report, { kind: "file" }, false, last.windowId);
  expect(one.map((m) => [m.player, m.number])).toEqual(
    all.map((m) => [m.player, m.number]),
  );
});
