// Game object ids (LogGuide Object ID): the top byte is the kind, 10 a player and 40 an enemy or other NPC.
// Checked against 3.0.3.7 logs, where every 10 actor in 03 has a job and every owner field is a 10 id.

// An id as logged, in the 8-digit upper-case form the analyses key on.
export const normalizeId = (id: string) => id.toUpperCase().padStart(8, "0");
export const hex8 = (id: number) =>
  id.toString(16).toUpperCase().padStart(8, "0");
export const prefix = (id: number) => Math.floor(id / 0x1000000);
export const isPlayer = (id: number) => prefix(id) === 0x10;
export const isPlayerId = (id: string) => isPlayer(Number.parseInt(id, 16));
// The player a line counts for: its source, else a pet's or summon's player owner, else 0.
export const creditOf = (source: number, owner: number) =>
  isPlayer(source) ? source : isPlayer(owner) ? owner : 0;
