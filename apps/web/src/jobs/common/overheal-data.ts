// xivanalysis 7.3 Overheal overrides; only direct action heals can be attributed in ACT.

// checklist: counted in the overall share and judged against the target.
export type Category = Readonly<{
  key: string;
  ids: readonly number[];
  checklist?: boolean;
}>;
// Heals that also give a shield fall in a category by the statuses at the cast: a plain heal while the healer has (or,
// with without, lacks) a status, else by which targets already carry one of the shields.
export type Shields = Readonly<{
  ids: readonly number[];
  plain?: Readonly<{ status: number; without?: boolean }>;
  carried: readonly number[];
  category: (carried: readonly boolean[]) => string;
}>;
type Healer = Readonly<{
  categories: readonly Category[];
  shields?: Shields;
  // Heals xivanalysis leaves out.
  ignored?: readonly number[];
}>;

const GALVANIZE_AND_DIAGNOSIS = [297, 2607, 2609];
const overwritten = (carried: readonly boolean[]) =>
  carried.some(Boolean) ? "shieldOverwrite" : "shieldFresh";
const SCH_SHIELDS = [186, 37013, 37016, 185];
const SGE_SHIELDS = [24291, 24292, 37034];

export const HEALERS: Readonly<Record<string, Healer>> = {
  WHM: {
    categories: [
      { key: "gcd", ids: [120, 135, 124, 133, 37010, 131], checklist: true },
      { key: "abilities", ids: [3570], checklist: true },
      { key: "afflatus", ids: [16534, 16531] },
      { key: "hot", ids: [3569] },
      { key: "bell", ids: [25863, 25864, 28509] },
      { key: "other", ids: [3571, 140] },
    ],
  },
  AST: {
    categories: [
      { key: "gcd", ids: [3594, 3595, 3600, 3601, 37030], checklist: true },
      { key: "abilities", ids: [3614], checklist: true },
      { key: "neutral", ids: [] },
      { key: "cards", ids: [7445] },
      { key: "delayed", ids: [7440, 7441, 16558] },
      { key: "other", ids: [16556, 16553] },
    ],
    // Only Neutral Sect (1892) adds a shield (1921).
    shields: {
      ids: [3595, 3601, 37030],
      plain: { status: 1892, without: true },
      carried: [1921],
      category: (carried) => (carried.every(Boolean) ? "gcd" : "neutral"),
    },
  },
  SCH: {
    categories: [
      { key: "gcd", ids: [190], checklist: true },
      { key: "aetherflow", ids: [189, 3583], checklist: true },
      { key: "shieldOverwrite", ids: [], checklist: true },
      { key: "shieldFresh", ids: SCH_SHIELDS },
      { key: "fairy", ids: [16544, 16547, 16548] },
    ],
    // Emergency Tactics (792) turns the shield into healing.
    shields: {
      ids: SCH_SHIELDS,
      plain: { status: 792 },
      carried: GALVANIZE_AND_DIAGNOSIS,
      category: overwritten,
    },
    ignored: [802, 167, 25867],
  },
  SGE: {
    categories: [
      { key: "gcd", ids: [24284, 24286], checklist: true },
      { key: "abilities", ids: [24301], checklist: true },
      { key: "shieldOverwrite", ids: [], checklist: true },
      { key: "shieldFresh", ids: SGE_SHIELDS },
      { key: "addersgall", ids: [24296, 24299, 24303] },
      { key: "other", ids: [24310, 27524] },
    ],
    shields: {
      ids: SGE_SHIELDS,
      carried: GALVANIZE_AND_DIAGNOSIS,
      category: overwritten,
    },
  },
};
// Heals of every job that are not the healer's own choice.
export const IGNORED_HEALS: readonly number[] = [1302];

// What the page says when a share cannot be worked out.
export const MISSING = {
  hp: "治療目標的 HP 或最大 HP 不完整，無法估計這些治療的過量比例。",
  shields: "治療目標沒有狀態資料，無法區分新護盾與覆蓋既有護盾。",
  periodic:
    "24 行合計目標身上所有 HoT，無法按施放者與類型計算持續治療、觸發治療的過量比例。",
};
