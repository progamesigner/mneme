// Writes apps/web/src/rotation/proc-data.ts from xivanalysis (MIT): the trackedProcs of every job module
// that extends core Procs, with status and action ids from its data, patch layers applied (xa-data.mjs).
// Usage: node scripts/gen-proc-data.mjs <xivanalysis src dir> <game patch> <commit sha> <YYYY-MM-DD>
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadXaData } from "./xa-data.mjs";

const [src, patch, commit, retrieved] = process.argv.slice(2);
if (
  !src ||
  !/^\d+\.\d+$/.test(patch ?? "") ||
  !/^[0-9a-f]{40}$/.test(commit ?? "") ||
  !/^\d{4}-\d\d-\d\d$/.test(retrieved ?? "")
) {
  throw new Error(
    "usage: gen-proc-data.mjs <src dir> <patch> <commit sha> <YYYY-MM-DD>",
  );
}

const { actions, statuses } = await loadXaData(src, patch);
const idOf = (map, key, what) => {
  const id = map[key]?.id;
  if (!Number.isInteger(id) || id === map.UNKNOWN?.id)
    throw new Error(`no ${what} id for ${key}`);
  return id;
};

// ActionKey arrays exported from a job's CommonData.ts, spreads resolved.
const constants = (file) => {
  const text = readFileSync(file, "utf8");
  const raw = new Map(
    [
      ...text.matchAll(
        /export const ([A-Z0-9_]+): ActionKey\[\] = \[([\s\S]*?)\]/g,
      ),
    ].map((m) => [m[1], m[2]]),
  );
  const resolve = (name) => {
    const body = raw.get(name);
    if (body === undefined) throw new Error(`${file}: no constant ${name}`);
    return [...body.matchAll(/\.\.\.([A-Z0-9_]+)|'([A-Z0-9_]+)'/g)].flatMap(
      (m) => (m[1] ? resolve(m[1]) : [m[2]]),
    );
  };
  return resolve;
};

const jobsDir = join(src, "parser/jobs");
const rows = new Map();
for (const job of readdirSync(jobsDir).sort()) {
  const dir = join(jobsDir, job, "modules");
  let files;
  try {
    files = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f))
      .sort();
  } catch {
    continue;
  }
  for (const file of files) {
    const text = readFileSync(join(dir, file), "utf8");
    if (!/extends (?:CoreProcs|Procs) \{/.test(text)) continue;
    // Whether the module reports a proc's drops or overwrites: a suggestion over all its procs, the issue
    // table (unless that kind is hidden), a checklist over every proc, or a count named for that status.
    const reports = (kind, suggestion, hidden) => {
      const named = new Set(
        [
          ...text.matchAll(
            new RegExp(
              `get${kind}CountForStatus\\(this\\.data\\.statuses\\.([A-Z0-9_]+)\\.id\\)`,
              "g",
            ),
          ),
        ].map((m) => m[1]),
      );
      const all =
        new RegExp(`override ${suggestion} = true`).test(text) ||
        (/override showProcIssueOutput = true/.test(text) &&
          !new RegExp(`override ${hidden} = false`).test(text)) ||
        new RegExp(
          `get${kind}CountForStatus\\((?:buffStatus|proc\\.procStatus)\\.id\\)`,
        ).test(text);
      return (status) => all || named.has(status);
    };
    const reportsDrops = reports(
      "Drop",
      "showDroppedProcSuggestion",
      "showDroppedProcOutput",
    );
    const reportsOverwrites = reports(
      "Overwrite",
      "showOverwroteProcSuggestion",
      "showOverwrittenProcOutput",
    );
    // "= [\n\t\t{...},\n\t]" or "= [{...}]".
    const list = text.match(
      /trackedProcs(?:: ProcGroup\[\])? = \[([\s\S]*?)(?:\n\t\]|\}\])/,
    )?.[1];
    if (list === undefined) throw new Error(`${job}/${file}: no trackedProcs`);
    // actionMayConsumeAdditionalProcs: PCT returns true for one constant's actions.
    const more = text.match(
      /actionMayConsumeAdditionalProcs[\s\S]*?return this\.([a-zA-Z]+)\.includes/,
    )?.[1];
    const moreConst =
      more &&
      text.match(new RegExp(`${more} = fillActionIds\\(([A-Z0-9_]+),`))?.[1];
    const resolve = /fillAction/.test(text)
      ? constants(join(dir, "CommonData.ts"))
      : undefined;
    const moreIds = moreConst
      ? new Set(resolve(moreConst).map((k) => idOf(actions, k, "action")))
      : new Set();
    if (more && !moreConst)
      throw new Error(`${job}/${file}: unread consume rule`);
    // One group per procStatus, up to the next one.
    for (const group of list.split(/(?=procStatus:)/).slice(1)) {
      const status = group.match(
        /procStatus: this\.data\.statuses\.([A-Z0-9_]+)/,
      )?.[1];
      if (!status) throw new Error(`${job}/${file}: group without status`);
      const fill = group.match(
        /consumeActions: fillActions\(([A-Z0-9_]+),/,
      )?.[1];
      const keys = fill
        ? resolve(fill)
        : [
            ...(
              group.match(/consumeActions: \[([\s\S]*?)\]/)?.[1] ?? ""
            ).matchAll(/this\.data\.actions\.([A-Z0-9_]+)/g),
          ].map((m) => m[1]);
      if (keys.length === 0)
        throw new Error(`${job}/${file} ${status}: no actions`);
      const ids = keys.map((k) => idOf(actions, k, "action"));
      const statusId = idOf(statuses, status, "status");
      const stacks = statuses[status].stacksApplied ?? 1;
      const key = `${job.toUpperCase()} ${statusId}`;
      const old = rows.get(key);
      // RDM tracks Grand Impact Ready in two modules; it is reported when either module reports it.
      rows.set(key, {
        job: job.toUpperCase(),
        statusId,
        stacks,
        overwrite: /mayOverwrite: true/.test(group) ? 1 : 0,
        dropped: old?.dropped || reportsDrops(status) ? 1 : 0,
        overwritten: old?.overwritten || reportsOverwrites(status) ? 1 : 0,
        ids,
        more: ids.filter((id) => moreIds.has(id)),
      });
    }
  }
}
const lines = [...rows.values()].map(
  (r) =>
    `${r.job} ${r.statusId} ${r.stacks} ${r.overwrite}${r.dropped}${r.overwritten} ${r.ids.join(",")} ${r.more.join(",") || "-"}`,
);
writeFileSync(
  new URL("../apps/web/src/rotation/proc-data.ts", import.meta.url),
  `// Generated by scripts/gen-proc-data.mjs; do not edit by hand.
// Source: xivanalysis job Procs modules and src/data with layers up to patch ${patch} (https://github.com/xivanalysis/xivanalysis), MIT.
// Commit: ${commit}. Retrieved: ${retrieved}. License: third-party/xivanalysis/LICENSE.
// Each line: job, proc status id, stacksApplied, flags (mayOverwrite, drops reported, overwrites reported; 1/0),
// consuming action ids, the ones among them that may consume further procs too ("-" = none).
export const PROC_ROWS = \`
${lines.join("\n")}
\`;
`,
);
console.log(`${lines.length} procs`);
