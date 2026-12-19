// Bump when buildReport's JSON for the same log changes; a saved report from another version is stale. That JSON
// includes values taken from game data tables while reading (recasts, charges, party buffs, mitigation). Not
// covered: what the page computes from a report (personal and job checks, gauges, PvP and synced skips, findings,
// timeline, trends), which runs again with the current code; and the log header the worker sends beside the report.
// analysis-version.test.ts pins a digest of the report over fixed logs and fails until this number is raised.
export const ANALYSIS_VERSION = 2;
