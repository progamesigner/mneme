<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { BLM_ERRORS, type BlmCount } from "../rotation/blm";
import { ESTEEM_ACTIONS } from "../rotation/drk";
import { PROCS } from "../rotation/procs";
import DataTable, {
  type Cell,
  type Column,
  type Row,
} from "../ui/DataTable.vue";
import SectionHead from "../ui/SectionHead.vue";
import { usePartTips } from "./part-tips";

// The job's own checks past its buff windows: combos, procs, DoTs and the job-specific tables (BLM, AST, MNK,
// DNC, DRK), each a table with a jump to the time.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const tips = usePartTips();
const { skillName } = useFormat();
const { review } = usePull();

type Table = Readonly<{
  label: string;
  columns: readonly Column[];
  rows: readonly Row[];
  head?: boolean;
}>;
type Section = Readonly<{
  // Names the section's heading id and its explanation (rotation.rules.<tip>).
  key: string;
  tip?: string;
  title: string;
  summary: string;
  tone?: string | undefined;
  // Checked only on synthetic logs.
  unverified?: boolean;
  // Shown in place of the first table when it has no rows.
  empty?: string;
  tables: readonly Table[];
}>;

const skill = (id: number) => skillName(id, "");
const names = (ids: readonly number[]) => ids.map(skill).join(" → ");
const col = (key: string, label: string, num = false): Column => ({
  key,
  label,
  num,
});
const at = () => col("at", t("rotation.combo.at"));
const jump = (fromMs: number, start: number, toMs: number) => ({
  times: [
    {
      at: fromMs,
      go: () => review(props.analysis.row.player, { fromMs: start, toMs }),
    },
  ],
});
// A mistake at one moment: the 10 s that led to it and the GCD after.
const moment = (ms: number) => jump(ms, Math.max(0, ms - 10000), ms + 2500);
const loss = (n: number, text: string | number = n): Cell => ({
  text,
  tone: n > 0 ? "hold" : "muted",
});
const pct = (n: number) => `${n.toFixed(1)}%`;
const total = <T>(items: readonly T[], of: (item: T) => number) =>
  items.reduce((n, x) => n + of(x), 0);

function combos(list: PersonalAnalysis["combos"]): Section | undefined {
  if (!list) return undefined;
  const title = t("rotation.combo.title");
  return {
    key: "combos",
    tip: "combo",
    title,
    summary: t("rotation.combo.summary", { n: list.length }),
    empty: t("rotation.combo.clean"),
    tables: [
      {
        label: title,
        columns: [
          at(),
          col("issue", t("rotation.combo.issue")),
          col("action", t("rotation.combo.action")),
          col("chain", t("rotation.combo.chain")),
        ],
        rows: list.map((c, key) => ({
          key,
          cells: {
            at: moment(c.at),
            issue: t(`rotation.combo.type.${c.type}`),
            action: skill(c.actionId),
            chain: {
              text: c.chain.length ? names(c.chain) : "—",
              tone: "muted",
            },
          },
        })),
      },
    ],
  };
}

// The logged status name the player had, else the first action that uses it.
function procName(statusId: number) {
  const { effects, abbreviation } = props.analysis.row;
  const proc = PROCS.get(abbreviation)?.find((p) => p.statusId === statusId);
  return (
    effects.find((e) => e.effectId === statusId)?.name ||
    skill(proc?.actions[0] ?? 0)
  );
}
function procs(check: PersonalAnalysis["procs"]): Section | undefined {
  if (!check) return undefined;
  const { rows, issues } = check;
  const title = t("rotation.proc.title");
  const name = col("name", t("rotation.proc.name"));
  return {
    key: "procs",
    title,
    summary: t("rotation.proc.summary", {
      dropped: total(rows, (r) => r.dropped),
      overwritten: total(rows, (r) => r.overwritten),
    }),
    empty: t("rotation.proc.none"),
    tables: [
      {
        label: title,
        columns: [
          name,
          col("gained", t("rotation.proc.gained"), true),
          col("used", t("rotation.proc.used"), true),
          col("dropped", t("rotation.proc.type.dropped"), true),
          col("overwritten", t("rotation.proc.type.overwritten"), true),
        ],
        rows: rows.map((r) => ({
          key: r.statusId,
          cells: {
            name: procName(r.statusId),
            gained: r.gained,
            used: r.used,
            dropped: loss(r.dropped),
            overwritten: loss(r.overwritten),
          },
        })),
      },
      {
        label: t("rotation.proc.list"),
        columns: [
          at(),
          name,
          col("issue", t("rotation.combo.issue")),
          col("lost", t("rotation.proc.lost"), true),
        ],
        rows: issues.map((p, key) => ({
          key,
          cells: {
            at: moment(p.at),
            name: procName(p.statusId),
            issue: t(`rotation.proc.type.${p.type}`),
            lost: p.lost,
          },
        })),
      },
    ],
  };
}

function dots(check: PersonalAnalysis["dots"]): Section | undefined {
  if (!check) return undefined;
  const title = t("rotation.dot.title");
  return {
    key: "dots",
    title,
    summary: t("rotation.dot.summary", {
      percent: pct(check.percent),
      target: `${check.target}%`,
    }),
    tone: check.percent >= check.target ? "good" : "hold",
    tables: [
      {
        label: title,
        columns: [
          col("action", t("rotation.combo.action")),
          col("uptime", t("rotation.dot.uptime"), true),
          col("clip", t("rotation.dot.clip"), true),
          col("applied", t("rotation.dot.applied"), true),
          col("targets", t("rotation.dot.targets"), true),
        ],
        rows: check.rows.map((r) => ({
          key: r.statusId,
          cells: {
            action: skill(r.actionId),
            uptime: pct(r.uptime),
            clip: loss(r.clipPerMinute, (r.clipPerMinute / 1000).toFixed(1)),
            applied: r.applications,
            targets: r.targets,
          },
        })),
      },
    ],
  };
}

function blm(cycles: PersonalAnalysis["blm"]): Section | undefined {
  if (!cycles) return undefined;
  const title = t("rotation.blm.title");
  // xivanalysis lists only cycles with an error above "short" (final or downtime cycles stay hidden).
  const flagged = cycles.filter((c) => BLM_ERRORS[c.error] > BLM_ERRORS.short);
  const count = ({ actual, expected }: BlmCount): Cell =>
    expected === undefined
      ? { text: actual, tone: "muted" }
      : {
          text: `${actual} / ${expected}`,
          tone: actual < expected ? "hold" : "good",
        };
  const spells = {
    f1: skill(141),
    f3: skill(152),
    f4: skill(3577),
    despair: skill(16505),
    flareStar: skill(36989),
    manafont: skill(158),
    paradox: skill(25797),
    thunder: skill(36986),
  };
  return {
    key: "blm",
    title,
    summary: t(
      "rotation.blm.summary",
      { flagged: flagged.length, total: cycles.length },
      cycles.length,
    ),
    tone: flagged.length ? "hold" : "good",
    empty: t("rotation.blm.none"),
    tables: [
      {
        label: title,
        columns: [
          at(),
          col("reason", t("rotation.blm.reason")),
          col("fire4", spells.f4, true),
          col("despair", spells.despair, true),
          col("flareStar", spells.flareStar, true),
        ],
        rows: flagged.map((c) => ({
          key: c.start,
          cells: {
            at: jump(c.start, c.start, c.end),
            reason: {
              text: t(`rotation.blm.error.${c.error}`, spells),
              tag: c === cycles.at(-1) ? t("rotation.blm.last") : undefined,
            },
            fire4: count(c.fire4),
            despair: count(c.despair),
            flareStar: count(c.flareStar),
          },
        })),
      },
    ],
  };
}

const VERDICT_TONE = { gain: "good", neutral: "muted", loss: "hold" } as const;
function triplecast(
  check: PersonalAnalysis["triplecast"],
): Section | undefined {
  if (!check) return undefined;
  const { windows, overwritten } = check;
  const title = skill(7421);
  return {
    key: "triplecast",
    title,
    summary: t(
      "rotation.triplecast.summary",
      { n: windows.length, overwritten },
      windows.length,
    ),
    tone: overwritten ? "hold" : undefined,
    tables: [
      {
        label: title,
        columns: [
          at(),
          col("spells", t("rotation.triplecast.spells")),
          col("b3", t("rotation.triplecast.b3", { b3: skill(154) })),
        ],
        rows: windows.map((w) => ({
          key: w.start,
          cells: {
            at: jump(w.start, w.start, w.end),
            spells: names(w.actions),
            b3: w.blizzard3
              ? {
                  text: t(`rotation.triplecast.verdict.${w.blizzard3}`),
                  tone: VERDICT_TONE[w.blizzard3],
                }
              : { text: "—", tone: "muted" },
          },
        })),
      },
    ],
  };
}

function mnk(m: PersonalAnalysis["mnk"]): Section | undefined {
  if (!m) return undefined;
  const title = t("rotation.mnk.title");
  const spells = {
    pb: skill(69),
    shift: skill(4262),
    reply: skill(36950),
    revolution: skill(25765),
    rush: skill(25769),
  };
  // Each finding: its message, then a count that should be 0 or how many of a total were right.
  const items: [string, number | { correct: number; total: number }][] = [
    ["formless", m.formless],
    ["reset", m.reset],
    ["skipped", m.skipped],
    ["dropped", m.dropped],
    ["balanceShort", total(m.balances, (b) => Math.max(0, b.stacks - b.used))],
    ["balanceBad", total(m.balances, (b) => b.bads)],
    ["nadiOvercap", m.nadiOvercap],
    ["lostPhantomRush", m.lostPhantomRushes],
    ["formlessUse", m.formlessUse],
    ["balanceAfterOpo", m.balanceAfterOpo],
    ["firesReplyAfterOpo", m.firesReplyAfterOpo],
    ["formlessOverwrites", m.formlessOverwrites],
    ["revolutions", m.revolutions],
  ];
  const missed = (v: (typeof items)[number][1]) =>
    typeof v === "number" ? v : v.total - v.correct;
  const bad = items.filter(([, v]) => missed(v) > 0).length;
  return {
    key: "mnk",
    title,
    summary: t("rotation.mnk.summary", { n: bad }),
    tone: bad ? "hold" : undefined,
    unverified: true,
    tables: [
      {
        label: title,
        head: false,
        columns: [col("item", ""), col("value", t("table.value"), true)],
        rows: items.map(([key, v]) => ({
          key,
          cells: {
            item: t(`rotation.mnk.item.${key}`, spells),
            value: loss(
              missed(v),
              typeof v === "number" ? v : `${v.correct} / ${v.total}`,
            ),
          },
        })),
      },
      {
        label: spells.pb,
        columns: [
          col("at", t("rotation.ast.window", { buff: spells.pb })),
          col("used", t("rotation.mnk.used"), true),
          col("shift", spells.shift, true),
        ],
        rows: m.balances.map((b) => ({
          key: b.at,
          cells: {
            at: jump(b.at, b.at, b.at + 20000),
            used: {
              text: `${b.used} / ${b.stacks}`,
              tone: b.used < b.stacks ? "hold" : "good",
            },
            shift: loss(b.bads),
          },
        })),
      },
    ],
  };
}

function esteem(windows: PersonalAnalysis["esteem"]): Section | undefined {
  if (!windows) return undefined;
  const title = t("rotation.esteem.title");
  const flagged = windows.filter((w) => !w.full).length;
  return {
    key: "esteem",
    title,
    summary: t("rotation.esteem.summary", { flagged, total: windows.length }),
    tone: flagged ? "hold" : undefined,
    unverified: true,
    tables: [
      {
        label: title,
        columns: [
          at(),
          ...ESTEEM_ACTIONS.map((id) => col(`${id}`, skill(id), true)),
        ],
        rows: windows.map((w) => ({
          key: w.start,
          cells: {
            at: {
              ...jump(w.start, w.start, Math.min(w.end, w.start + 25000)),
              tag: w === windows.at(-1) ? t("rotation.blm.last") : undefined,
            },
            ...Object.fromEntries(
              ESTEEM_ACTIONS.map((id, k) => [
                id,
                {
                  text: w.uses[k],
                  tone: w.full ? "muted" : w.uses[k] === 1 ? "good" : "hold",
                },
              ]),
            ),
          },
        })),
      },
    ],
  };
}

const DANCE_ISSUES = ["missed", "unclean", "extraMoves", "zeroStep"] as const;
function dances(all: PersonalAnalysis["dances"]): Section | undefined {
  if (!all) return undefined;
  const title = t("rotation.dance.title");
  const flagged = all.filter((d) => DANCE_ISSUES.some((k) => d[k]));
  return {
    key: "dances",
    title,
    summary: t("rotation.dance.summary", {
      flagged: flagged.length,
      total: all.length,
    }),
    tone: flagged.length ? "hold" : undefined,
    unverified: true,
    tables: [
      {
        label: title,
        columns: [
          at(),
          col("dance", t("rotation.dance.dance")),
          col("reason", t("rotation.blm.reason")),
        ],
        rows: flagged.map((d) => ({
          key: d.at,
          cells: {
            at: jump(d.at, d.at, d.at + 8000),
            dance: `${skill(d.step)} → ${d.finish ? skill(d.finish) : "—"} (${t("rotation.dance.moves", { n: d.moves }, d.moves)})`,
            reason: {
              text: DANCE_ISSUES.filter((k) => d[k])
                .map((k) => t(`rotation.dance.issue.${k}`))
                .join(t("listSep")),
              tone: "hold",
            },
          },
        })),
      },
    ],
  };
}

function ast(check: PersonalAnalysis["ast"]): Section | undefined {
  if (!check) return undefined;
  const { draw, divination } = check;
  const title = t("rotation.ast.title");
  const lost = draw.missed || draw.overwritten || draw.cards < draw.maxCards;
  return {
    key: "ast",
    title,
    summary: t("rotation.ast.summary", draw),
    tone: lost ? "hold" : undefined,
    unverified: true,
    tables: [
      {
        label: title,
        columns: [
          col("at", t("rotation.ast.window", { buff: skill(16552) })),
          col("cards", t("rotation.ast.cards"), true),
          col("lightspeed", skill(3606)),
        ],
        rows: divination.map((w) => ({
          key: w.fromMs,
          cells: {
            at: jump(w.fromMs, w.fromMs, w.toMs),
            cards: {
              text: `${w.cards} / 2`,
              tone: w.cards < 2 ? "hold" : "good",
            },
            lightspeed: w.lightspeed
              ? { text: t("rotation.ast.used"), tone: "good" }
              : { text: t("rotation.ast.unused"), tone: "hold" },
          },
        })),
      },
    ],
  };
}

const sections = computed(() => {
  const a = props.analysis;
  return [
    combos(a.combos),
    procs(a.procs),
    dots(a.dots),
    blm(a.blm),
    triplecast(a.triplecast),
    mnk(a.mnk),
    esteem(a.esteem),
    dances(a.dances),
    ast(a.ast),
  ].filter((s) => s !== undefined);
});
</script>

<template>
  <div class="details">
    <section
      v-for="s in sections"
      :key="s.key"
      class="rule"
      :aria-labelledby="`rule-${s.key}`"
    >
      <SectionHead
        :id="`rule-${s.key}`"
        :tip-label="tips.ruleLabel(s.title)"
        :parts="tips.rule(s.tip ?? s.key)"
        >{{ s.title }}
        <span
          v-if="s.unverified"
          class="tag"
          :title="t('rotation.unverifiedTip')"
          >{{
            t("rotation.unverified")
          }}</span
        >
        <small :class="s.tone">{{ s.summary }}</small></SectionHead
      >
      <p v-if="s.empty && !s.tables[0]?.rows.length" class="note">
        {{ s.empty }}
      </p>
      <template v-for="(table, i) in s.tables" :key="i">
        <DataTable v-if="table.rows.length" v-bind="table" />
      </template>
    </section>
  </div>
</template>

<style scoped>
.details {
  display: grid;
  gap: 12px;
}
.rule {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.tag {
  margin-inline-start: 8px;
}
small.good {
  color: var(--good);
}
small.hold {
  color: var(--hold);
  font-weight: 600;
}
</style>
