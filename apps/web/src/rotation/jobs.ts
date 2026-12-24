import { atPatch, type Patch } from "../patch";
import type { Versioned } from "../patch-data";
import type { AdjustInput, Group, WindowRule } from "./windows";

// Buff window rules per job abbreviation, transcribed from xivanalysis job modules (MIT,
// third-party/xivanalysis/LICENSE). Ids are xivanalysis ACTIONS and STATUSES ids.

type Rest = Omit<WindowRule, "key" | "actionId" | "statuses" | "durationMs">;
// A window of a status on the player: its key, the action and status, how many seconds it lasts, and what it should hold.
const buff = (
  key: string,
  actionId: number,
  status: number,
  seconds: number,
  rest: Rest,
): WindowRule => ({
  key,
  actionId,
  statuses: [status],
  durationMs: seconds * 1000,
  ...rest,
});
// A window that opens at a cast, for effects the log shows on nobody or only on the enemy.
const after = (
  key: string,
  casts: readonly [number, ...number[]],
  seconds: number,
  rest: Rest,
): WindowRule => ({
  key,
  actionId: casts[0],
  statuses: [],
  fromCasts: casts,
  durationMs: seconds * 1000,
  ...rest,
});
// Tinctures (core/modules/Tincture.ts and each job's Tincture module): Medicated on the player.
const tincture = (rest: Rest) => buff("tincture", 0, 49, 30, rest);

// What a window should hold: n casts among some actions, each of some actions once, or none of them.
const per = (n: number, ...actions: number[]): Group => ({ actions, per: n });
const each = (...ids: number[]) => ids.map((id) => per(1, id));
const none = (...ids: number[]) =>
  ids.map((id): Group => ({ ...per(0, id), limit: true }));
const count = (w: AdjustInput, ...ids: number[]) =>
  w.inside.filter((c) => ids.includes(c.id)).length;

const HOLY_SPIRIT = 7384;
const HOLY_CIRCLE = 16458;
const DIVINE_MIGHT = 2673;
// Confiteor and the three Blades.
const CONFITEOR = [16459, 25748, 25749, 25750];

// DRG: Battle Litany, Lance Charge and Life of the Dragon (drg/modules/BattleLitany.tsx, LanceCharge.tsx,
// BloodOfTheDragon.tsx) expect the same set.
const DRAGONFIRE_DIVE = 96;
const DRAGONFIRE_MS = 120000;
const RISE_OF_THE_DRAGON = 36953;
const GEIRSKOGUL = 3555;
const NASTROND = 7400;
// Dragonfire Dive (120 s) fits every other 60 s window: not expected when the last window used it and it
// is still on cooldown for the whole window (LanceCharge.tsx DfdTracker).
const dragonfire = (w: AdjustInput, g: Group) => {
  const own = [DRAGONFIRE_DIVE, RISE_OF_THE_DRAGON].includes(g.actions[0] ?? 0);
  if (!own || count(w, DRAGONFIRE_DIVE) === 1) return 0;
  const last = w.casts.findLast(
    (c) => c.id === DRAGONFIRE_DIVE && c.at < w.fromMs,
  );
  const cooling = last && last.at + DRAGONFIRE_MS - w.fromMs >= 20000;
  return cooling && w.previous?.some((c) => c.id === DRAGONFIRE_DIVE) ? -1 : 0;
};
const drg = (nastronds: number): readonly WindowRule[] => {
  const set = {
    gcds: { expected: 8 },
    expect: [
      ...each(16478, 7399, DRAGONFIRE_DIVE, RISE_OF_THE_DRAGON, GEIRSKOGUL),
      per(nastronds, NASTROND),
      ...each(16480, 36956),
    ],
  };
  return [
    buff("battleLitany", 3557, 786, 20, set),
    buff("lanceCharge", 85, 1864, 20, { ...set, adjust: dragonfire }),
    after("lifeOfTheDragon", [GEIRSKOGUL], 20, { ...set, adjust: dragonfire }),
  ];
};

// RPR: Arcane Circle, Enshroud (rpr/modules/ArcaneCircle.tsx, Enshroud.tsx) and Tincture.
const REAPINGS = [24396, 24395, 24397];
const LEMURES = [24399, 24400];
const SACRIFICIUM = 36969;
const COMMUNIO = 24398;

// GNB: No Mercy (gnb/modules/NoMercy.tsx). xivanalysis compares the GCD in ms with 2.47, so Gnashing Fang is always
// expected once; until 7.4 Lion Heart is expected when Bloodfest or Lion Heart is in the window.
const LION_HEART = 36939;
const BLOODFEST = 16164;
const gnb = (everyLionHeart: boolean): readonly WindowRule[] => [
  buff("noMercy", 16138, 1831, 20, {
    gcds: { expected: 9 },
    expect: [
      ...each(16146, 16147, 16150, 25760, 16153, 16165, 16159),
      per(everyLionHeart ? 1 : 0, LION_HEART),
    ],
    adjust: (w, g) =>
      !everyLionHeart &&
      g.actions[0] === LION_HEART &&
      count(w, BLOODFEST, LION_HEART) > 0
        ? 1
        : 0,
  }),
  tincture({
    expect: [
      ...each(16153),
      per(2, 16146),
      ...each(25760, LION_HEART, 16159, 16165),
    ],
  }),
];

// DRK: Delirium's three stacks go to the combo or to Impalement (AoE); an Impalement replaces a combo step, the last
// one first.
const DELIRIUM_COMBO = [36928, 36929, 36930];
const IMPALEMENT = 36931;
const delirium = (w: AdjustInput, g: Group) => {
  const combo = count(w, ...DELIRIUM_COMBO);
  const aoe = count(w, IMPALEMENT);
  const [id = 0] = g.actions;
  if (id === IMPALEMENT) return combo + aoe < 3 ? aoe - 3 : -combo;
  return aoe >= 3 - DELIRIUM_COMBO.indexOf(id) ? -1 : 0;
};

// MNK: Six-sided Star counts as two GCDs. Blitz, Riddle of Wind and drift evaluators are not ported.
const sixSided = (w: AdjustInput) => -count(w, 16476);

const TEN_CHI_JIN = 7403;
const TENRI_JINDO = 36961;

const REAWAKEN = 34626;
const OUROBOROS = 34631;
const GENERATIONS = [34627, 34628, 34629, 34630];
const LEGACIES = [34640, 34641, 34642, 34643];
const reawakens = {
  expect: [per(2, REAWAKEN), per(2, OUROBOROS)],
  opener: { withinMs: 30000, add: { [REAWAKEN]: -1, [OUROBOROS]: -1 } },
};

const TECHNICAL_FINISHES = [16004, 16193, 16194, 16195, 16196] as const;
const DANCE_MOVES = [15999, 16000, 16001, 16002];
const LAST_DANCE = 36983;
const SABER_DANCE = 16005;
const DNC_BASIC = [15989, 15991, 15990, 15993, 15995, 15994];

// BRD: a GCD under Army's Muse adds one to the expectation.
const ARMYS_MUSE = 1932;
const museGcds = (least: number) => (w: AdjustInput) =>
  w
    .spansOf(ARMYS_MUSE)
    .some(
      ([a, b]) =>
        w.inside.filter((c) => c.gcd && c.at > a && c.at < b).length >= least,
    )
    ? 1
    : 0;
const muse = { gcds: { expected: 8, adjust: museGcds(1) } };
const IRON_JAWS = 3560;

export const JOB_WINDOWS: Readonly<Record<string, readonly WindowRule[]>> = {
  // Fight or Flight (pld/modules/FightOrFlight.tsx) and Requiescat (pld/modules/Requiescat.tsx).
  PLD: [
    buff("fightOrFlight", 20, 76, 20, {
      // Clemency is a spell, not a weaponskill the buff boosts.
      ignore: [3541],
      gcds: { expected: 8 },
      expect: [
        // Goring Blade, Confiteor and the three Blades.
        ...each(3538, ...CONFITEOR),
        // Three of Royal Authority, Atonement, Supplication, Sepulchre or Holy Spirit.
        per(3, 3539, 16460, 36918, 36919, HOLY_SPIRIT),
        // Blade of Honor, Expiacion, Circle of Scorn, Intervene.
        ...each(36922, 25747, 23, 16461),
      ],
    }),
    // Imperator grants Requiescat at level 96 and above.
    buff("requiescat", 36921, 1368, 30, {
      sameTimestamp: true,
      track: [HOLY_SPIRIT, HOLY_CIRCLE, ...CONFITEOR],
      // Holy spells under Divine Might do not spend Requiescat stacks.
      skip: (c, has) =>
        [HOLY_SPIRIT, HOLY_CIRCLE].includes(c.id) && has(DIVINE_MIGHT),
      expect: each(...CONFITEOR),
      // Less than one GCD of the buff outside downtime: the window cannot hold the combo.
      adjust: (w) => (w.uptimeMs < w.gcdMs ? -1 : 0),
    }),
    tincture({
      gcds: { expected: 12 },
      expect: each(25747, 23, 3538, ...CONFITEOR, HOLY_SPIRIT),
    }),
  ],
  DRG: drg(1),
  RPR: [
    buff("arcaneCircle", 24405, 2599, 20, {
      expect: [
        per(7, ...REAPINGS),
        per(4, ...LEMURES),
        per(2, SACRIFICIUM),
        per(1, 24385),
        per(2, COMMUNIO),
      ],
      // The opener circle costs half a burst, rounded up (ArcaneCircle.tsx OPENER_FEE).
      opener: {
        withinMs: 15000,
        add: { 24396: -3, 24399: -2, [SACRIFICIUM]: -1, [COMMUNIO]: -1 },
      },
    }),
    buff("enshroud", 24394, 2593, 30, {
      sameTimestamp: true,
      track: [...REAPINGS, ...LEMURES, SACRIFICIUM, COMMUNIO],
      expect: [
        per(4, ...REAPINGS),
        per(2, ...LEMURES),
        ...each(SACRIFICIUM, COMMUNIO),
      ],
    }),
    tincture({
      expect: [per(2, COMMUNIO)],
      opener: { withinMs: 15000, add: { [COMMUNIO]: -1 } },
    }),
  ],
  // Meikyo Shisui (sam/modules/Meikyo.tsx): three sen GCDs.
  SAM: [
    buff("meikyoShisui", 7499, 1233, 15, {
      sameTimestamp: true,
      track: [7477, 36963, 7478, 7479, 25780, 7481, 7484, 7482, 7485, 7480],
      gcds: {
        expected: 3,
        stacks: true,
        allowed: [7481, 7482, 7480, 7485, 7484],
      },
    }),
  ],
  // Zoe (sge/modules/Zoe.tsx) spent on a GCD heal, and Tincture.
  SGE: [
    buff("zoe", 24300, 2611, 30, {
      sameTimestamp: true,
      track: [24318, 24284, 24291, 24286, 24292, 37034],
      gcds: { expected: 1, stacks: true },
    }),
    tincture({ expect: [per(2, 24313), ...each(24314, 37033)] }),
  ],
  // Manafication (rdm/modules/Manafication.tsx, 7.3 and earlier): six GCDs that spend it.
  RDM: [
    buff("manafication", 7521, 1971, 15, {
      sameTimestamp: true,
      track: [
        7527, 45960, 7528, 45961, 7529, 45962, 7530, 37002, 37003, 16528, 37004,
        25855, 16524, 25856, 16525, 7511, 7510, 16526, 7514, 7523, 7525, 7526,
        16530, 25858, 37006,
      ],
      gcds: {
        expected: 6,
        stacks: true,
        allowed: [
          7527, 45960, 7528, 45961, 7529, 45962, 7530, 37002, 37003, 7526, 7525,
          16530, 25858, 25856, 7511, 25855, 7510, 37006, 37004, 16528, 7514,
          16525, 16524,
        ],
      },
    }),
  ],
  // Tincture modules of jobs without other window checks. Dia is expected once more in the opener.
  WHM: [
    tincture({
      expect: [...each(3571, 16532), per(3, 37009)],
      opener: { withinMs: 10000, add: { 16532: 1 } },
    }),
  ],
  WAR: [
    tincture({
      gcds: { expected: 12 },
      expect: [
        ...each(25753, 36925, 36924),
        per(3, 7386),
        per(1, 7387, 25752),
        per(2, 16465, 16463),
        per(3, 3549, 3550),
      ],
    }),
  ],
  MCH: [
    tincture({
      // The Automaton Queen's Pile Bunker and Crowned Collider count for the player.
      pets: [16503, 25787],
      expect: [
        ...each(2878),
        { ...per(1, 2876), statusEnds: 851 },
        ...each(25787, 36982),
        per(10, 36978),
      ],
      // Five Blazing Shots in the opener.
      opener: { withinMs: 10000, add: { 36978: -5 } },
    }),
  ],
  GNB: gnb(false),
  // Blood Weapon and Delirium (drk/modules/BloodWeapon.tsx, Delirium.tsx) and Tincture. Esteem is not checked (its
  // evaluator reads Living Shadow's own casts by level).
  DRK: [
    buff("bloodWeapon", 3625, 742, 15, {
      sameTimestamp: true,
      gcds: { expected: 3, stacks: true },
    }),
    buff("delirium", 7390, 3836, 15, {
      sameTimestamp: true,
      expect: [...each(...DELIRIUM_COMBO), per(3, IMPALEMENT)],
      adjust: delirium,
    }),
    tincture({
      expect: [
        per(3, ...DELIRIUM_COMBO, IMPALEMENT),
        per(2, 7392, 7391),
        per(2, 25757),
        per(1, 3643, 3641),
        per(1, 36932),
        per(5, 16470, 16469),
      ],
      // One Bloodspiller in the opener.
      opener: { withinMs: 10000, add: { 7392: -1 } },
    }),
  ],
  // Riddle of Fire and Brotherhood (mnk/modules/RiddleOfFire.tsx, Brotherhood.tsx).
  MNK: [
    buff("riddleOfFire", 7395, 1181, 20, {
      gcds: { expected: 11, adjust: sixSided },
      expect: none(36940, 36942, 36943, 4262),
      // Meditations and Form Shift are allowed in downtime only.
      adjust: (w, g) =>
        w.inside.filter((c) => g.actions.includes(c.id) && w.inDowntime(c.at))
          .length,
    }),
    buff("brotherhood", 7396, 1185, 20, {
      gcds: { expected: 10, adjust: sixSided },
    }),
  ],
  // Kunai's Bane (nin/modules/KunaisBaneWindow.tsx). Mudras are not GCDs here; Ten Chi Jin adds one GCD and Tenri
  // Jindo; the opener window has one Raiton fewer and allows one Armor Crush. The debuff goes on the enemy, so the
  // window opens at the cast; it lands 1.25 s later and lasts 15 s.
  NIN: [
    after("kunaisBane", [36958], 16.25, {
      ignore: [2259, 18805, 2261, 18806, 2263, 18807],
      gcds: {
        expected: 7,
        adjust: (w) => (count(w, TEN_CHI_JIN) ? 1 : 0),
      },
      expect: [
        per(1, 16492, 16491),
        per(2, 2267),
        ...each(3566, TENRI_JINDO),
        ...none(3563),
      ],
      opener: { withinMs: 12000, add: { 2267: -1, 3563: 1 } },
      adjust: (w, g) =>
        g.actions[0] === TENRI_JINDO && !count(w, TEN_CHI_JIN) ? -1 : 0,
    }),
  ],
  // Starry Muse (pct/modules/StarryMuse.tsx, 7.3): no additive spells under it.
  PCT: [
    buff("starryMuse", 34675, 3685, 20, {
      ignore: [34682],
      expect: none(34650, 34651, 34652, 34656, 34657, 34658, 34662),
    }),
  ],
  // Searing Light (smn/modules/SearingLight.tsx).
  SMN: [buff("searingLight", 25801, 2703, 30, { expect: each(36991) })],
  // Reawaken, Serpent's Ire (vpr/modules/Reawaken.tsx, SerpentsIre.tsx) and Tincture.
  VPR: [
    buff("reawaken", REAWAKEN, 3670, 30, {
      sameTimestamp: true,
      track: [
        REAWAKEN,
        ...GENERATIONS,
        ...LEGACIES,
        OUROBOROS,
        34633,
        34644,
        34645,
      ],
      expect: [per(4, ...GENERATIONS), per(4, ...LEGACIES), per(1, OUROBOROS)],
    }),
    after("serpentsIre", [34647], 30, reawakens),
    tincture(reawakens),
  ],
  // Divination (ast/modules/Divination.tsx) and Tincture; cards and Lightspeed are in ast.ts.
  AST: [
    buff("divination", 16552, 1878, 20, {
      gcds: { expected: 8 },
      expect: each(7444, 37029, 16554),
    }),
    tincture({
      track: [25871, 16554, 25872, 25874, 7444, 7439, 16552, 37029],
      expect: each(16554, 16552, 37029, 7444),
    }),
  ],
  // Technical Finish (dnc/modules/Technicalities.tsx) opens at the finish for the buff's 20 s. Last Dance and Saber
  // Dance may fall one short when no basic GCD was used. Dance correctness is not ported.
  DNC: [
    after("technicalFinish", TECHNICAL_FINISHES, 20, {
      ignore: [7, ...DANCE_MOVES, ...TECHNICAL_FINISHES],
      gcds: { expected: 8 },
      expect: [
        ...each(36985, 36984, 25792, 25790),
        per(4, LAST_DANCE, SABER_DANCE),
        ...each(25791),
        ...none(...DNC_BASIC),
      ],
      adjust: (w, g) =>
        g.actions[0] === LAST_DANCE &&
        count(w, ...g.actions) < g.per &&
        !w.inside.some((c) => c.gcd && DNC_BASIC.includes(c.id))
          ? -1
          : 0,
    }),
  ],
  // The burst (all of Raging Strikes, Battle Voice, Radiant Finale; brd/modules/BuffWindows/BurstWindow.tsx), Army's
  // Muse and the three buffs alone (MuseBuffWindow).
  BRD: [
    {
      key: "burst",
      actionId: 0,
      statuses: [125, 141, 2964],
      all: true,
      durationMs: 20000,
      gcds: { expected: 7, required: true, adjust: museGcds(2) },
      expect: [
        { ...per(1, 107), statusEnds: 128, after: [7409, 16494] },
        ...each(IRON_JAWS, 16496, 25784, 36977, 36976, 3558, 3562),
        per(3, 36975, 117),
      ],
      // The first Apex Arrow takes about a minute to fill.
      opener: { withinMs: 60000, add: { 16496: -1, 25784: -1 } },
      // Iron Jaws is expected once per enemy the player hit in the window (adjustExpectedBarrageIronJawsCount).
      adjust: (w, g) =>
        g.actions[0] === IRON_JAWS
          ? Math.max(0, new Set(w.inside.flatMap((c) => c.enemies)).size - 1)
          : 0,
    },
    buff("armysMuse", 0, ARMYS_MUSE, 10, {
      gcds: { expected: 5, required: true },
    }),
    buff("ragingStrikes", 101, 125, 20, muse),
    buff("battleVoice", 118, 141, 20, muse),
    buff("radiantFinale", 25785, 2964, 20, muse),
  ],
};

// Rules of other versions (same modules, same commit unless noted).
const OTHER_VERSIONS: readonly Versioned<string, readonly WindowRule[]>[] = [
  // Manafication no longer has a window to fill.
  { key: "RDM", from: "7.4", value: [] },
  // Every No Mercy should hold Lion Heart, as Bloodfest comes back as often.
  { key: "GNB", from: "7.4", value: gnb(true) },
  // Geirskogul gave three Nastronds, all expected in each window (commit 20acf40a).
  { key: "DRG", before: "7.1", value: drg(3) },
  // A Starry Muse may hold one additive spell, so there is nothing to limit.
  { key: "PCT", from: "7.2", before: "7.3", value: [] },
];

// A job's window rules in a game version; undefined for a job without any.
export const jobWindowRules = (
  job: string,
  patch?: Patch,
): readonly WindowRule[] | undefined =>
  atPatch(OTHER_VERSIONS, job, patch) ?? JOB_WINDOWS[job];

// 3+ scored real level 100 PvE windows, matched by an independent script that caught a planted error.
export const VERIFIED: ReadonlySet<string> = new Set(
  `
PLD.fightOrFlight PLD.requiescat PLD.tincture
DRG.battleLitany DRG.lanceCharge DRG.lifeOfTheDragon
RPR.arcaneCircle RPR.enshroud SAM.meikyoShisui SGE.zoe RDM.manafication
WHM.tincture WAR.tincture DRK.bloodWeapon DRK.delirium
MNK.riddleOfFire MNK.brotherhood PCT.starryMuse GNB.noMercy
DNC.technicalFinish NIN.kunaisBane VPR.reawaken VPR.serpentsIre VPR.tincture
SMN.searingLight MCH.tincture
BRD.burst BRD.armysMuse BRD.ragingStrikes BRD.battleVoice BRD.radiantFinale
`
    .trim()
    .split(/\s+/),
);
