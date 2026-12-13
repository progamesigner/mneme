// Job code to English abbreviation, copied from cactbot resources/util.ts (nameToJobEnum).
// Source: https://github.com/OverlayPlugin/cactbot at commit 36b206c78a6615bbedfaa9e0b74be24e0d2a9175.
// License: Apache-2.0, Copyright 2017-2024 https://github.com/OverlayPlugin/cactbot (third-party/cactbot/LICENSE).
// Changes: kept codes 1-43 only (dropped NONE: 0), reformatted as a frozen TypeScript table.
// Retrieved: 2026-12-14. No NOTICE file exists in that commit.
export const jobAbbreviations: Readonly<Record<number, string>> = Object.freeze(
  {
    1: "GLA",
    2: "PGL",
    3: "MRD",
    4: "LNC",
    5: "ARC",
    6: "CNJ",
    7: "THM",
    8: "CRP",
    9: "BSM",
    10: "ARM",
    11: "GSM",
    12: "LTW",
    13: "WVR",
    14: "ALC",
    15: "CUL",
    16: "MIN",
    17: "BTN",
    18: "FSH",
    19: "PLD",
    20: "MNK",
    21: "WAR",
    22: "DRG",
    23: "BRD",
    24: "WHM",
    25: "BLM",
    26: "ACN",
    27: "SMN",
    28: "SCH",
    29: "ROG",
    30: "NIN",
    31: "MCH",
    32: "DRK",
    33: "AST",
    34: "SAM",
    35: "RDM",
    36: "BLU",
    37: "GNB",
    38: "DNC",
    39: "RPR",
    40: "SGE",
    41: "VPR",
    42: "PCT",
    43: "BST",
  },
);

export const jobAbbreviation = (code: number): string | undefined =>
  Object.hasOwn(jobAbbreviations, code) ? jobAbbreviations[code] : undefined;
