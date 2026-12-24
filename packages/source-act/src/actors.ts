// Game object ids (LogGuide Object ID): the top byte is the kind, 10 a player and 40 an enemy or other NPC.
// Checked against 3.0.3.7 logs, where every 10 actor in 03 has a job and every owner field is a 10 id.
const PLAYER = 0x10;
const NPC = 0x40;
// The target of an action that has none.
export const NO_TARGET = 0xe0000000;

// An id as logged, in the 8-digit upper-case form the analyses key on.
export const normalizeId = (id: string) => id.toUpperCase().padStart(8, "0");
export const parseId = (id: string) => Number.parseInt(id, 16);
const texts = new Map<number, string>();
export function hex8(id: number): string {
  let text = texts.get(id);
  if (text === undefined) {
    text = normalizeId(id.toString(16));
    texts.set(id, text);
  }
  return text;
}
const isKind = (id: number, kind: number) =>
  id >= kind * 0x1000000 && id < (kind + 1) * 0x1000000;
export const isPlayer = (id: number) => isKind(id, PLAYER);
export const isNpc = (id: number) => isKind(id, NPC);
export const isPlayerId = (id: string) => isPlayer(parseId(id));
// The player a line counts for: its source, else a pet's or summon's player owner, else 0.
export const creditOf = (source: number, owner: number) =>
  isPlayer(source) ? source : isPlayer(owner) ? owner : 0;
