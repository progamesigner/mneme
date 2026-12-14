import {
  partyBuffs,
  summarizeLog,
  type UptimeWindow,
} from "@review/source-act";

export type EffectUptime = Readonly<{
  effectId: number;
  name: string;
  // Share of the window the player had this status.
  share: number;
  party: boolean;
}>;
export type ReportRow = Readonly<{
  player: number;
  abbreviation: string;
  damage: number;
  dps: number;
  share: number;
  // Uptime share per column of the window's partyBuffs; 0 when the player never had it.
  buffs: readonly number[];
  // Every status the player had in the window, highest share first.
  effects: readonly EffectUptime[];
}>;
export type BuffColumn = Readonly<{ effectId: number; name: string }>;
export type WindowReport = Readonly<{
  windowId: number;
  startMs: number;
  durationMs: number | undefined;
  status: "summary" | "no-skill-data" | "invalid";
  damage: number;
  dps: number;
  rows: readonly ReportRow[];
  // Party buffs (cactbot partyOnly) that some player in rows had, in cactbot order.
  partyBuffs: readonly BuffColumn[];
}>;
export type Report = Readonly<{
  windows: readonly WindowReport[];
  diagnostics: number;
}>;

const partyOrder = [...partyBuffs.keys()];

function effectsOf(uptime: UptimeWindow | undefined, actor: number) {
  const effects = (uptime?.rows ?? [])
    .filter((row) => Number.parseInt(row.target, 16) === actor)
    .map((row) =>
      Object.freeze({
        effectId: row.effectId,
        name: row.effectName,
        share: row.share,
        party: partyBuffs.has(row.effectId),
      }),
    );
  effects.sort((a, b) => b.share - a.share || a.effectId - b.effectId);
  return effects;
}

// Two statuses can share a name (embolden 511 for the party, 4D7 on the caster); add the id to tell them apart.
function columnsOf(effects: readonly EffectUptime[][]): BuffColumn[] {
  const found = new Map<number, string>();
  for (const list of effects)
    for (const e of list) if (e.party) found.set(e.effectId, e.name);
  const ids = partyOrder.filter((id) => found.has(id));
  const names = ids.map((id) => found.get(id) ?? "");
  return ids.map((effectId, i) => {
    const name = names[i] ?? "";
    const shared = names.indexOf(name) !== names.lastIndexOf(name);
    return Object.freeze({
      effectId,
      name: shared ? `${name}（${effectId.toString(16).toUpperCase()}）` : name,
    });
  });
}

// Players are numbered by first appearance in a summary row, so the report shows no ids or names.
export function buildReport(chunks: Iterable<Uint8Array>): Report {
  const players = new Map<number, number>();
  const windows: WindowReport[] = [];
  const uptime = new Map<number, UptimeWindow>();
  let diagnostics = 0;
  for (const item of summarizeLog(chunks)) {
    if (item.type === "uptime") {
      uptime.set(item.uptime.windowId, item.uptime);
      continue;
    }
    if (item.type === "diagnostic") {
      diagnostics++;
      continue;
    }
    const { windowId, startMs, endMs, skills } = item.result;
    const summary = skills.status === "summary" ? skills.summary : undefined;
    const effects = (summary?.rows ?? []).map((row) =>
      effectsOf(uptime.get(windowId), row.actor),
    );
    const partyBuffs = columnsOf(effects);
    const rows = (summary?.rows ?? []).map((row, i) => {
      if (!players.has(row.actor)) players.set(row.actor, players.size + 1);
      const own = effects[i] ?? [];
      return Object.freeze({
        player: players.get(row.actor) ?? 0,
        abbreviation: row.abbreviation,
        damage: row.damage,
        dps: row.dps,
        share: row.damage / (summary?.damage || 1),
        buffs: Object.freeze(
          partyBuffs.map(
            (c) => own.find((e) => e.effectId === c.effectId)?.share ?? 0,
          ),
        ),
        effects: Object.freeze(own),
      });
    });
    windows.push(
      Object.freeze({
        windowId,
        startMs,
        durationMs: endMs === undefined ? undefined : endMs - startMs,
        status: skills.status,
        damage: summary?.damage ?? 0,
        dps: summary?.dps ?? 0,
        rows: Object.freeze(rows),
        partyBuffs: Object.freeze(partyBuffs),
      }),
    );
  }
  return Object.freeze({ windows: Object.freeze(windows), diagnostics });
}
