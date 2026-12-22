// A made-up ACT log for tests and the home page's sample report: no real player's data. Two pulls of one boss at
// level 100 (a wipe, then a clear with one member swapped), then a level-synced pull in another zone. Each pull has
// party buffs, pets, heals, HoT and DoT ticks, an enemy cast and raidwide, an add that dies, untargetable time, a cast
// cancel, deaths and a Raise; the wipe ends with a wipe attack.

type Member = Readonly<{ id: string; job: number; name: string }>;

const PLD = { id: "10000001", job: 0x13, name: "Aster Pld" };
const WAR = { id: "10000002", job: 0x15, name: "Brin War" };
const WHM = { id: "10000003", job: 0x18, name: "Cael Whm" };
const SCH = { id: "10000004", job: 0x1c, name: "Dara Sch" };
const MNK = { id: "10000005", job: 0x14, name: "Eli Mnk" };
const BRD = { id: "10000006", job: 0x17, name: "Fen Brd" };
const SMN = { id: "10000007", job: 0x1b, name: "Gwen Smn" };
const BLM = { id: "10000008", job: 0x19, name: "Hal Blm" };
const DRG = { id: "10000009", job: 0x16, name: "Ivo Drg" };
// Not in the party: in the first pull gives MNK a card and heals WAR once, so it appears only in that death's recap.
const AST = { id: "1000000A", job: 0x21, name: "Jo Ast" };
const EOS = "40010004";
const BAHAMUT = "40010007";
const BOSS = "40001000";
const ADD = "40001001";
const BOSS_HP = 30000000;
const NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    [PLD, WAR, WHM, SCH, MNK, BRD, SMN, BLM, DRG, AST].map((m) => [
      m.id,
      m.name,
    ]),
  ),
  [EOS]: "Eos",
  [BAHAMUT]: "Demi-Bahamut",
  [BOSS]: "Boss",
  [ADD]: "Add",
  E0000000: "",
};
const nameOf = (id: string) => NAMES[id] ?? "";
const MEMBER_HP = 100000;

// Filler GCD of each job: action id and name.
const FILLER: Readonly<Record<number, readonly [number, string]>> = {
  [PLD.job]: [9, "Fast Blade"],
  [WAR.job]: [31, "Heavy Swing"],
  [WHM.job]: [16533, "Glare III"],
  [SCH.job]: [25865, "Broil IV"],
  [MNK.job]: [53, "Bootshine"],
  [BRD.job]: [16495, "Burst Shot"],
  [SMN.job]: [3579, "Ruin III"],
  [BLM.job]: [3577, "Fire IV"],
  [DRG.job]: [75, "True Thrust"],
};

const WAR_COMBO = [
  [31, "Heavy Swing"],
  [37, "Maim"],
  [42, "Storm's Path"],
] as const;

const at = (s: number) => {
  const ms = Math.round(s * 1000);
  const hh = 12 + Math.floor(ms / 3600000);
  const mm = Math.floor(ms / 60000) % 60;
  const ss = Math.floor(ms / 1000) % 60;
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  return `2026-12-13T${pad(hh)}:${pad(mm)}:${pad(ss)}.${pad(ms % 1000, 3)}0000+08:00`;
};

const combatant = (
  s: number,
  id: string,
  name: string,
  job: number,
  level: number,
  owner = "0000",
  // BNpcNameID: the game's name table row, which pets have.
  nameId = 0,
) =>
  `03|${at(s)}|${id}|${name}|${job.toString(16)}|${level.toString(16)}|${owner}|FBF|World|${nameId}|0|${MEMBER_HP}|${MEMBER_HP}|10000|10000|||1.5|2.5|3.5|0.5|c`;

let sequence = 0;
// A 21 line, or a 22 line when it is one of count targets; heal puts the amount in the heal field instead of damage.
function action(
  s: number,
  source: string,
  [actionId, name]: readonly [number, string],
  target: string,
  o: Readonly<{
    damage?: number;
    heal?: number;
    hp?: number;
    maxHp?: number;
    seq?: number;
    index?: number;
    count?: number;
    owner?: string;
    combo?: boolean;
  }> = {},
) {
  const tail = Array<string>(30).fill("0");
  tail[0] = String(o.hp ?? 0);
  tail[1] = String(o.maxHp ?? 0);
  tail[12] = "10000";
  tail[20] = (o.seq ?? ++sequence).toString(16).toUpperCase();
  tail[21] = String(o.index ?? 0);
  tail[22] = String(o.count ?? 1);
  tail[23] = o.owner ?? "00";
  // Past 0xFFFF, ACT sets 0x4000 and splits the amount over the bytes (amountOf in source-act).
  const amount = (n: number) =>
    n > 0xffff
      ? (
          ((n >> 8) & 0xff) * 0x1000000 +
          (n & 0xff) * 0x10000 +
          0x4000 +
          (n >> 16)
        )
          .toString(16)
          .padStart(8, "0")
      : `${n.toString(16)}0000`;
  const pair = o.heal
    ? ["4", amount(o.heal)]
    : o.damage
      ? ["3", amount(o.damage)]
      : ["0", "0"];
  // A landed combo step has effect type 1B with bit 100.
  const combo = o.combo ? ["11B", "0"] : ["0", "0"];
  const kind = (o.count ?? 1) > 1 ? "22" : "21";
  return `${kind}|${at(s)}|${source}|${nameOf(source)}|${actionId.toString(16).toUpperCase()}|${name}|${target}|${nameOf(target)}|${[...pair, ...combo, ...Array<string>(12).fill("0"), ...tail].join("|")}|c`;
}

const gain = (
  s: number,
  effect: number,
  name: string,
  seconds: number,
  source: string,
  target: string,
) =>
  `26|${at(s)}|${effect.toString(16).toUpperCase()}|${name}|${seconds.toFixed(2)}|${source}|${nameOf(source)}|${target}|${nameOf(target)}|00|${MEMBER_HP}|${MEMBER_HP}|c`;
const lose = (
  s: number,
  effect: number,
  name: string,
  source: string,
  target: string,
) =>
  `30|${at(s)}|${effect.toString(16).toUpperCase()}|${name}|0.00|${source}|${nameOf(source)}|${target}|${nameOf(target)}|00|${MEMBER_HP}|${MEMBER_HP}|c`;
const tick = (
  s: number,
  which: "DoT" | "HoT",
  effect: number,
  amount: number,
  source: string,
  target: string,
) =>
  `24|${at(s)}|${target}|${nameOf(target)}|${which}|${effect.toString(16).toUpperCase()}|${amount.toString(16).toUpperCase()}|${MEMBER_HP / 2}|${MEMBER_HP}|${Array<string>(8).fill("0").join("|")}|${source}|${nameOf(source)}|${Array<string>(11).fill("0").join("|")}|c`;
const bar = (
  s: number,
  source: string,
  [actionId, name]: readonly [number, string],
  target: string,
  castS: number,
) =>
  `20|${at(s)}|${source}|${nameOf(source)}|${actionId.toString(16).toUpperCase()}|${name}|${target}|${nameOf(target)}|${castS.toFixed(3)}|1|2|3|4|c`;
const death = (s: number, target: string, source: string) =>
  `25|${at(s)}|${target}|${nameOf(target)}|${source}|${nameOf(source)}|c`;
const director = (s: number, command: string) =>
  `33|${at(s)}|80030516|${command}|00|00|00|00|c`;

type Pull = Readonly<{
  start: number;
  members: readonly Member[];
  // Boss HP share at the start and at the end.
  from: number;
  to: number;
  outcome: "wipe" | "clear";
  level: number;
}>;

const LENGTH = 60;

function pull({ start, members, from, to, outcome, level }: Pull): string[] {
  const t = (s: number) => start + s;
  const lines: [number, string][] = [];
  const add = (s: number, line: string) => lines.push([s, line]);
  const has = (m: Member) => members.includes(m);
  const bossHp = (s: number) =>
    Math.max(1, Math.round(BOSS_HP * (from - ((from - to) * s) / LENGTH)));
  // WAR dies at 25 s and gets up at 38 s; it casts nothing in between.
  const down = (m: Member, s: number) => m === WAR && s >= 24 && s < 38;
  // The boss is untargetable from 42 to 47 s.
  const away = (s: number) => s >= 42 && s < 47;
  add(t(0), `260|${at(t(0))}|1|1|1|1|c`);
  members.forEach((m, i) => {
    const filler = FILLER[m.job] as readonly [number, string];
    let casts = 0;
    for (let s = 1 + i * 0.1; s < LENGTH - 1; s += 2.5) {
      if (down(m, s) || away(s)) continue;
      // Black mage casts Fire IV with a cast bar; one cast is cancelled.
      if (m === BLM) {
        add(t(s - 2.4), bar(t(s - 2.4), m.id, filler, BOSS, 2.8));
        if (casts === 4) {
          casts++;
          add(
            t(s),
            `23|${at(t(s))}|${m.id}|${m.name}|${filler[0].toString(16).toUpperCase()}|${filler[1]}|Cancelled|c`,
          );
          continue;
        }
      }
      // WAR runs its three-step combo; the other jobs repeat one filler.
      const step = casts++ % 3;
      const act =
        m === WAR ? (WAR_COMBO[step] as readonly [number, string]) : filler;
      add(
        t(s),
        action(t(s), m.id, act, BOSS, {
          damage: 3000 + i * 250,
          hp: bossHp(s),
          maxHp: BOSS_HP,
          combo: m === WAR && step > 0,
        }),
      );
    }
  });
  // Party buffs from BRD and MNK at 6 s, 15 and 20 s long, on every member.
  const buffs: [Member, [number, string], number, string, number][] = [
    [BRD, [118, "Battle Voice"], 0x8d, "Battle Voice", 15],
    [MNK, [7396, "Brotherhood"], 0x4a1, "Brotherhood", 20],
    [SMN, [25801, "Searing Light"], 0xa8f, "Searing Light", 20],
    [DRG, [3557, "Battle Litany"], 0x312, "Battle Litany", 20],
  ];
  for (const [owner, act, effect, name, seconds] of buffs) {
    if (!has(owner)) continue;
    add(t(6), action(t(6), owner.id, act, owner.id));
    for (const m of members) {
      add(t(6.1), gain(t(6.1), effect, name, seconds, owner.id, m.id));
      add(
        t(6.1 + seconds),
        lose(t(6.1 + seconds), effect, name, owner.id, m.id),
      );
    }
  }
  // Own buffs: Fight or Flight and a Medicated potion.
  if (has(PLD)) {
    add(t(5), action(t(5), PLD.id, [20, "Fight or Flight"], PLD.id));
    add(t(5.1), gain(t(5.1), 0x4c, "Fight or Flight", 20, PLD.id, PLD.id));
    add(t(25.1), lose(t(25.1), 0x4c, "Fight or Flight", PLD.id, PLD.id));
  }
  if (has(WAR)) add(t(3), action(t(3), WAR.id, [52, "Infuriate"], WAR.id));
  // A single-target card from the astrologian outside the party, in the first pull.
  if (members === PULL1) {
    add(t(8), gain(t(8), 0xf2f, "the Balance", 15, AST.id, MNK.id));
    add(t(23), lose(t(23), 0xf2f, "the Balance", AST.id, MNK.id));
  }
  if (has(SMN)) add(t(7), gain(t(7), 0x31, "Medicated", 30, SMN.id, SMN.id));
  // Pets: the fairy heals the tank, Demi-Bahamut hits the boss.
  if (has(SCH)) {
    add(t(0.5), combatant(t(0.5), EOS, "Eos", 0, level, SCH.id, 1398));
    for (let s = 4; s < LENGTH; s += 10)
      add(
        t(s),
        action(t(s), EOS, [802, "Embrace"], PLD.id, {
          heal: 4000,
          hp: 70000,
          maxHp: MEMBER_HP,
          owner: SCH.id,
        }),
      );
  }
  if (has(SMN)) {
    add(
      t(0.5),
      combatant(t(0.5), BAHAMUT, "Demi-Bahamut", 0, level, SMN.id, 6566),
    );
    for (let s = 9; s < 24; s += 3)
      add(
        t(s),
        action(t(s), BAHAMUT, [7428, "Wyrmwave"], BOSS, {
          damage: 5000,
          hp: bossHp(s),
          maxHp: BOSS_HP,
          owner: SMN.id,
        }),
      );
  }
  // Healer heals and a Regen on the tank; a DoT from the boss on WAR.
  if (has(WHM)) {
    add(
      t(12),
      action(t(12), WHM.id, [137, "Regen"], PLD.id, {
        heal: 2000,
        hp: 60000,
        maxHp: MEMBER_HP,
      }),
    );
    add(t(12.1), gain(t(12.1), 0x9e, "Regen", 18, WHM.id, PLD.id));
    for (let s = 15; s < 30; s += 3)
      add(t(s), tick(t(s), "HoT", 0, 1500, "E0000000", PLD.id));
    add(
      t(21),
      action(t(21), WHM.id, [124, "Medica"], WHM.id, {
        heal: 9000,
        hp: 95000,
        maxHp: MEMBER_HP,
      }),
    );
  }
  for (let s = 9; s < 21; s += 3)
    add(t(s), tick(t(s), "DoT", 0, 800, BOSS, WAR.id));
  // A raidwide: a cast bar, then one hit on every member, under PLD's Reprisal.
  if (has(PLD)) add(t(17), gain(t(17), 0x4a9, "Reprisal", 15, PLD.id, BOSS));
  add(t(14), bar(t(14), BOSS, [0x7a1, "Cataclysm"], BOSS, 5));
  sequence++;
  for (const [i, m] of members.entries())
    add(
      t(19),
      action(t(19), BOSS, [0x7a1, "Cataclysm"], m.id, {
        damage: 30000,
        hp: 90000,
        maxHp: MEMBER_HP,
        seq: sequence,
        index: i,
        count: members.length,
      }),
    );
  // WAR dies to two boss hits and is raised by WHM.
  if (has(WAR)) {
    add(
      t(23),
      action(t(23), BOSS, [0x7a2, "Cleave"], WAR.id, {
        damage: 40000,
        hp: 60000,
        maxHp: MEMBER_HP,
      }),
    );
    if (members === PULL1)
      add(
        t(23.5),
        action(t(23.5), AST.id, [3594, "Benefic"], WAR.id, {
          heal: 5000,
          hp: 20000,
          maxHp: MEMBER_HP,
        }),
      );
    add(
      t(24.5),
      action(t(24.5), BOSS, [0x7a2, "Cleave"], WAR.id, {
        damage: 40000,
        hp: 20000,
        maxHp: MEMBER_HP,
      }),
    );
    add(t(25), death(t(25), WAR.id, BOSS));
    if (has(WHM)) {
      add(t(27), bar(t(27), WHM.id, [125, "Raise"], WAR.id, 8));
      add(t(35), action(t(35), WHM.id, [125, "Raise"], WAR.id));
      add(t(35.1), gain(t(35.1), 0x94, "Raise", 60, WHM.id, WAR.id));
      add(t(38), gain(t(38), 0x1a2, "Transcendent", 5, WAR.id, WAR.id));
    }
  }
  // An add appears and dies; the boss leaves for 5 s.
  add(t(30), combatant(t(30), ADD, "Add", 0, 100));
  for (const [i, m] of members.slice(0, 3).entries())
    add(
      t(31 + i),
      action(t(31 + i), m.id, FILLER[m.job] as [number, string], ADD, {
        damage: 20000,
        hp: 30000,
        maxHp: 60000,
      }),
    );
  add(t(40), death(t(40), ADD, members[0]?.id ?? PLD.id));
  add(t(42), `34|${at(t(42))}|${BOSS}|Boss|${BOSS}|Boss|00|c`);
  add(t(47), `34|${at(t(47))}|${BOSS}|Boss|${BOSS}|Boss|01|c`);
  if (outcome === "wipe") {
    // A wipe attack: one hit on every member for six times their max HP.
    sequence++;
    for (const [i, m] of members.entries())
      add(
        t(LENGTH - 1),
        action(t(LENGTH - 1), BOSS, [0x7a3, "Doom"], m.id, {
          damage: 6 * MEMBER_HP,
          hp: MEMBER_HP,
          maxHp: MEMBER_HP,
          seq: sequence,
          index: i,
          count: members.length,
        }),
      );
    for (const m of members)
      add(t(LENGTH - 0.5), death(t(LENGTH - 0.5), m.id, BOSS));
    add(t(LENGTH), director(t(LENGTH), "40000005"));
    add(t(LENGTH + 0.5), `260|${at(t(LENGTH + 0.5))}|0|0|1|1|c`);
    add(t(LENGTH + 5), director(t(LENGTH + 5), "4000000F"));
  } else {
    add(t(LENGTH), director(t(LENGTH), "40000003"));
    add(t(LENGTH + 0.5), `260|${at(t(LENGTH + 0.5))}|0|0|1|1|c`);
  }
  // A stable sort keeps same-time lines in the order written.
  return lines.sort((a, b) => a[0] - b[0]).map(([, line]) => line);
}

const PULL1 = [PLD, WAR, WHM, SCH, MNK, BRD, SMN, BLM] as const;
const PULL2 = [PLD, WAR, WHM, SCH, MNK, DRG, SMN, BLM] as const;
const PULL3 = [PLD, WAR, WHM, SCH, MNK, BRD, SMN, BLM] as const;

// The whole log as text, lines ending in CRLF as ACT writes them.
const zone = (
  s: number,
  id: number,
  name: string,
  members: readonly Member[],
  level: number,
) => [
  `01|${at(s)}|${id.toString(16).toUpperCase()}|${name}|c`,
  ...members.map((m) => combatant(s, m.id, m.name, m.job, level)),
  combatant(s, BOSS, "Boss", 0, level),
];

export function syntheticLog(): string {
  sequence = 0;
  const lines = [
    `253|${at(0)}|FFXIV_ACT_Plugin Version: 2.7.0.0 (A1B2C3D4E5F60718)|c`,
    ...zone(0, 0x4ff, "Test Arena", [...PULL1, DRG, AST], 100),
    ...pull({
      start: 10,
      members: PULL1,
      from: 1,
      to: 0.4,
      outcome: "wipe",
      level: 100,
    }),
    ...pull({
      start: 100,
      members: PULL2,
      from: 1,
      to: 0,
      outcome: "clear",
      level: 100,
    }),
    ...zone(200, 0x3e8, "Test Dungeon", PULL3, 90),
    ...pull({
      start: 210,
      members: PULL3,
      from: 1,
      to: 0,
      outcome: "clear",
      level: 90,
    }),
  ];
  return lines.map((line) => `${line}\r\n`).join("");
}

// A later log of the same players: everyone stands in a town (03 lines), then only PLD and WAR fight. Read after
// syntheticLog with the same player map, it names players who are in none of its windows.
export function syntheticTownLog(): string {
  sequence = 0;
  const everyone = [...PULL1, DRG, AST];
  const lines = [
    `253|${at(0)}|FFXIV_ACT_Plugin Version: 2.7.0.0 (A1B2C3D4E5F60718)|c`,
    ...zone(0, 0x84, "Test Town", everyone, 100),
    ...zone(10, 0x4ff, "Test Arena", [PLD, WAR], 100),
    ...pull({
      start: 20,
      members: [PLD, WAR],
      from: 1,
      to: 0,
      outcome: "clear",
      level: 100,
    }),
  ];
  return lines.map((line) => `${line}\r\n`).join("");
}
