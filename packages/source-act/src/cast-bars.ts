import { normalizeId } from "./actors";
import type { Cancel, CastStart } from "./events";
import { type ClosedRange, windowList } from "./windowed";

export type CastBar = Readonly<{
  // Ids as 8 uppercase hex digits; names as logged.
  sourceId: string;
  sourceName: string;
  actionId: number;
  actionName: string;
  targetId: string;
  timeMs: number;
  castMs: number | undefined;
  lineNumber: number;
}>;
export type CastCancel = Readonly<{
  sourceId: string;
  actionId: number;
  actionName: string;
  timeMs: number;
  lineNumber: number;
  // Cast time spent before the cancel: the time since the source's last 20 line of the same action, at most its cast
  // time (xivanalysis Interrupts); 0 without such a line or a cast time.
  missedMs: number;
}>;
// Both in line order.
export type CastBarWindow = ClosedRange &
  Readonly<{ bars: readonly CastBar[] }>;
export type CancelWindow = ClosedRange &
  Readonly<{ cancels: readonly CastCancel[] }>;

// 20 and 23 lines per window. 20 lines are read wherever they are, so a cast begun before the window opened still
// pairs with its cancel.
export function castBarTracker() {
  const bars = windowList<CastBar>();
  const cancels = windowList<CastCancel>();
  // Source id to its last cast bar, until a cancel uses it.
  const last = new Map<string, CastBar>();
  return {
    start(event: CastStart, timeMs: number, open: boolean) {
      const { sourceName, actionId, actionName, castMs, lineNumber } = event;
      const sourceId = normalizeId(event.sourceId);
      const targetId = normalizeId(event.targetId);
      const bar = {
        sourceId,
        sourceName,
        actionId,
        actionName,
        targetId,
        timeMs,
        castMs,
        lineNumber,
      };
      last.set(sourceId, bar);
      if (open) bars.push(bar);
    },
    cancel(event: Cancel, timeMs: number, open: boolean) {
      const { actionId, actionName, lineNumber } = event;
      const sourceId = normalizeId(event.sourceId);
      const bar = last.get(sourceId);
      last.delete(sourceId);
      if (!open) return;
      const missedMs =
        bar?.actionId === actionId
          ? Math.max(0, Math.min(timeMs - bar.timeMs, bar.castMs ?? 0))
          : 0;
      cancels.push({
        sourceId,
        actionId,
        actionName,
        timeMs,
        lineNumber,
        missedMs,
      });
    },
    bars: {
      close(range: ClosedRange | undefined): CastBarWindow | undefined {
        const kept = bars.take(range);
        return range && kept && { ...range, bars: kept };
      },
    },
    cancels: {
      close(range: ClosedRange | undefined): CancelWindow | undefined {
        const kept = cancels.take(range);
        return range && kept && { ...range, cancels: kept };
      },
    },
  };
}
