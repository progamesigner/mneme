import { fightMemberNumbers } from "./members";
import { groupFiles, type Report } from "./report";
import { type SliceScope, sliceReport } from "./report-slice";
import { listFights } from "./trends";

export type PreviewMember = Readonly<{
  player: number;
  abbreviation: string;
  number: number | undefined;
  // The character name, when the share keeps names and the log has one.
  name: string | undefined;
}>;

// The members of a pull as a share's page will label them: worked out from the slice the share holds, as that page
// numbers members by the fights in the share, which can differ from the sharer's page with other logs open.
// windowId picks the pull, when the scope holds it; else the scope's first pull.
export function sharePreview(
  report: Report,
  scope: SliceScope,
  names: boolean,
  windowId?: number,
): readonly PreviewMember[] {
  const slice = sliceReport(report, scope);
  const pulls = slice.windows.filter((w) => w.status === "summary");
  const window =
    pulls.find((w) => w.windowId === windowId) ?? pulls[0] ?? slice.windows[0];
  if (!window) return [];
  const fight = listFights(groupFiles([slice])).find((f) =>
    f.pulls.some((p) => p.window.windowId === window.windowId),
  );
  const numbers = fightMemberNumbers(
    fight?.pulls.map((p) => p.window.rows) ?? [window.rows],
    slice.fightNumbers,
  );
  return window.rows
    .map((r) => ({
      player: r.player,
      abbreviation: r.abbreviation,
      number: numbers.get(r.player),
      name: names ? slice.names[r.player] : undefined,
    }))
    .sort((a, b) => (a.number ?? Infinity) - (b.number ?? Infinity));
}
