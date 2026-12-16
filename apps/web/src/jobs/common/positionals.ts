import type { JobRules } from "../finding";

// Shared rule for every job (xivanalysis core modules), keys common.positionals.*; each module returns nothing for jobs it
// does not apply to. See docs/architecture.md "xivanalysis 模組盤點" 共通類別.
export const positionals: JobRules = { modules: [], verified: [] };
