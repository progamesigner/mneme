<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { Translation, useI18n } from "vue-i18n";
import { mergeSpans } from "../cooldowns";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { isWipe } from "../raidwides";
import type { WindowReport } from "../report";
import { mitigationNames, personalStatuses } from "../statuses";
import { hitMitigated } from "../team";
import { clock, type View, viewOf } from "../timeline";
import EstimateMark from "../ui/EstimateMark.vue";
import GameIcon from "../ui/GameIcon.vue";
import InfoTip from "../ui/InfoTip.vue";
import NotLogged from "../ui/NotLogged.vue";
import SegmentedControl from "../ui/SegmentedControl.vue";
import PullTimeline from "./PullTimeline.vue";

// One member's timeline: the fight's lanes, then their own in groups (GCD, burst, cooldowns, mitigation, DoTs,
// statuses, gauges), each row with its number at the end, and their party buff stretches across every row. By
// default only the rows a check looks at are drawn; the rest open on request. With a range chosen the axis can
// zoom to it.
const props = defineProps<{
  window: WindowReport;
  analysis: PersonalAnalysis;
}>();
const range = defineModel<[number, number] | undefined>("range", {
  required: true,
});
defineSlots<{ tools?: () => unknown }>();
const { t } = useI18n();
const { seconds, skillName, percent } = useFormat();
const { label } = usePull();
const pull = ref<InstanceType<typeof PullTimeline>>();

const span = computed(() => props.window.durationMs ?? 0);
// The zoomed axis; it is set when zooming in or jumping while zoomed, not while dragging, so the axis holds still.
const view = ref<View>();
const zoom = computed({
  get: () => (view.value ? "range" : "all"),
  set: (to: string) => {
    view.value =
      to === "range" && range.value
        ? viewOf(range.value, span.value)
        : undefined;
  },
});
watch(range, (r) => {
  if (!r) view.value = undefined;
});
watch(
  () => props.window.windowId,
  () => {
    view.value = undefined;
  },
);
defineExpose({
  focus(fromMs: number, toMs: number) {
    pull.value?.focus(fromMs, toMs);
    if (view.value && range.value) view.value = viewOf(range.value, span.value);
  },
});
const zoomOptions = computed(() => [
  { key: "all", label: t("timeline.zoomAll") },
  {
    key: "range",
    label: t("timeline.zoomRange"),
  },
]);

type Bar = Readonly<{ from: number; to: number; kind: string; title?: string }>;
type Row = Readonly<{
  key: string;
  name: string;
  icon?: string | undefined;
  // The number at the row's end; estimate marks it as one, notLogged replaces it with why the log lacks it.
  value?: string | undefined;
  tone?: "hold" | "bad" | undefined;
  estimate?: boolean;
  // A message key the value goes into as {n}, so only the number carries the estimate mark.
  phrase?: string;
  notLogged?: string | undefined;
  title?: string | undefined;
  ticks?: readonly number[];
  tickKind?: string;
  bars?: readonly Bar[];
  marks?: readonly Readonly<{
    at: number;
    bad: boolean;
    wipe: boolean;
    title: string;
  }>[];
  gauge?: Readonly<{ d: string; wastes: readonly number[] }> | undefined;
  // Drawn only when every row is shown.
  extra?: boolean;
}>;
type Group = Readonly<{
  key: string;
  name: string;
  tip?: string;
  rows: readonly Row[];
}>;

const row = computed(() => props.analysis.row);
const skillLabel = (actionId: number, name: string, pet = false) =>
  skillName(actionId, name) + (pet ? t("pet") : "");
const castsOf = (ids: readonly number[]) =>
  row.value.skills
    .filter((k) => !k.pet && ids.includes(k.actionId))
    .flatMap((k) => k.times)
    .sort((a, b) => a - b);
const held = (spans: readonly (readonly [number, number])[]): Bar[] =>
  spans.map(([a, b]) => ({
    from: a,
    to: b,
    kind: "held",
    title: t("timeline.heldTitle", { from: clock(a), to: clock(b) }),
  }));

// The stretch from the first GCD to the last (plus one GCD) as solid bars, cut where the enemy is away; idle
// gaps are drawn over them in red.
const runs = (times: readonly number[]) => {
  if (!times.length) return [];
  const gcdMs = props.analysis.idle?.estimateMs ?? 2500;
  // A loop, not Math.min(...times): a long pull holds more casts than a call can take arguments.
  let first = Number.POSITIVE_INFINITY;
  let last = Number.NEGATIVE_INFINITY;
  for (const at of times) {
    first = Math.min(first, at);
    last = Math.max(last, at);
  }
  let spans: (readonly [number, number])[] = [
    [first, Math.min(span.value, last + gcdMs)],
  ];
  for (const [a, b] of props.window.downtime)
    spans = spans.flatMap(([f, e]) =>
      b <= f || a >= e
        ? [[f, e] as const]
        : [
            ...(a > f ? [[f, a] as const] : []),
            ...(b < e ? [[b, e] as const] : []),
          ],
    );
  return spans.map(([from, to]) => ({ from, to, kind: "run", title: "" }));
};
const gcd = computed<Group>(() => {
  const gcds = row.value.skills
    .filter((k) => k.kind === "gcd")
    .sort((a, b) => b.casts - a.casts);
  const idle = props.analysis.idle;
  return {
    key: "gcd",
    name: "GCD",
    tip: t("timeline.castsNote"),
    rows: [
      {
        key: "all-gcd",
        name: t("timeline.allGcd"),
        value: idle
          ? t("timeline.idleValue", { s: seconds(idle.idleMs) })
          : undefined,
        tone: idle?.gaps.length ? ("bad" as const) : undefined,
        bars: [
          ...runs(gcds.flatMap((k) => k.times)),
          ...(idle?.gaps ?? []).map((g) => ({
            from: g.offsetMs,
            to: g.offsetMs + g.idleMs,
            kind: "idle",
            title:
              t("timeline.idleTitle", {
                at: clock(g.offsetMs),
                s: (g.idleMs / 1000).toFixed(1),
              }) + (g.long ? t("timeline.idleLong") : ""),
          })),
          ...props.analysis.weaves.map((w) => ({
            from: w.fromMs,
            to: w.toMs,
            kind: "weave",
            title:
              t(
                "timeline.weaveTitle",
                {
                  at: clock(w.fromMs),
                  weaves: w.weaves,
                  allowed: w.allowed,
                  s: (w.delayMs / 1000).toFixed(1),
                },
                w.weaves,
              ) + (w.long ? t("timeline.weaveLong") : ""),
          })),
        ],
      },
      ...gcds.map((k) => ({
        key: `gcd-${k.pet}:${k.actionId}`,
        name: skillLabel(k.actionId, k.name, k.pet),
        icon: k.pet ? undefined : actionIcon(k.actionId),
        value: t("person.castCount", { n: k.casts }, k.casts),
        ticks: k.times,
        tickKind: "gcd",
        extra: true,
      })),
    ],
  };
});

// Burst statuses with their party buff windows; then cooldowns with uses against possible uses and time held ready.
const burstIds = computed(
  () => new Set((props.analysis.burst?.statuses ?? []).map((s) => s.actionId)),
);
const burst = computed<Group>(() => {
  const statuses = props.analysis.burst?.statuses ?? [];
  return {
    key: "burst",
    name: t("timeline.group.burst"),
    rows: statuses.map((s) => {
      const hit = s.windows - s.missed.length;
      const own = row.value.effects.find((e) => e.effectId === s.effectId);
      const name = s.actionId ? skillName(s.actionId, s.name) : s.name;
      return {
        key: `burst-${s.effectId}`,
        name,
        icon: s.actionId ? actionIcon(s.actionId) : undefined,
        value: s.windows
          ? t("person.burstOf", { hit, total: s.windows })
          : t("person.castCount", { n: s.uses }, s.uses),
        tone: hit < s.windows ? ("hold" as const) : undefined,
        bars: [
          ...(own?.spans ?? []).map(([a, b]) => ({
            from: a,
            to: b,
            kind: "burst",
            title: `${name} ${clock(a)}–${clock(b)}`,
          })),
          ...s.missed.map((m) => ({
            from: m.fromMs,
            to: m.toMs,
            kind: "missed",
            title: t("timeline.burstMissed", {
              from: clock(m.fromMs),
              to: clock(m.toMs),
            }),
          })),
        ],
        ticks: s.actionId && !own ? castsOf([s.actionId]) : [],
        tickKind: "ogcd",
      };
    }),
  };
});
const cooldowns = computed<Group>(() => {
  const listed = props.analysis.cooldowns.filter(
    (u) => !u.actionIds.some((id) => burstIds.value.has(id)),
  );
  const shown = new Set(listed.flatMap((u) => u.actionIds));
  const others = row.value.skills
    .filter((k) => k.kind !== "gcd" && (k.pet || !shown.has(k.actionId)))
    .sort((a, b) => b.casts - a.casts);
  return {
    key: "cooldowns",
    name: t("timeline.group.cooldowns"),
    tip: [
      t("cooldown.basis"),
      t("cooldown.data"),
      t("cooldown.next"),
      t("cooldown.role"),
    ].join(" "),
    rows: [
      ...listed.map((u) => ({
        key: `cd-${u.actionId}`,
        name: u.actionIds
          .map((id, i) => skillName(id, u.names[i] ?? ""))
          .join(t("nameSep")),
        icon: actionIcon(u.actionId),
        title: [
          t("person.recast", { s: u.recastMs / 1000 }),
          u.charges > 1
            ? t("cooldown.chargeCount", { n: u.charges }, u.charges)
            : "",
          u.dealsDamage ? "" : t("cooldown.supportTag"),
          u.early ? t("cooldown.early", { n: u.early }) : "",
          u.levelCap ? "" : t("cooldown.base"),
        ]
          .filter(Boolean)
          .join(t("partSep")),
        value:
          t("timeline.usedOf", { uses: u.uses, possible: u.possible }) +
          (u.heldMs >= 1000
            ? t("timeline.heldValue", { s: Math.round(u.heldMs / 1000) })
            : ""),
        tone: u.heldMs >= 1000 && u.dealsDamage ? ("hold" as const) : undefined,
        // Early uses or base table values make the possible uses a guess.
        estimate: u.early > 0 || !u.levelCap,
        ticks: castsOf(u.actionIds),
        tickKind: "ogcd",
        bars: held(u.held),
      })),
      ...others.map((k) => ({
        key: `ogcd-${k.pet}:${k.actionId}`,
        name: skillLabel(k.actionId, k.name, k.pet),
        icon: k.pet ? undefined : actionIcon(k.actionId),
        value: t("person.castCount", { n: k.casts }, k.casts),
        ticks: k.times,
        tickKind: k.kind,
        extra: true,
      })),
    ],
  };
});

// Mitigation: the job's defensives, then each raidwide that hit this member, hollow when mitigated, × if a wipe.
const mitigation = computed<Group>(() => {
  const hits = props.window.raidwides;
  const lacking = hits.some((r) => r.targets === undefined);
  const mine = hits.flatMap((r) => {
    const target = r.targets?.find((x) => x.player === row.value.player);
    return target
      ? [
          {
            at: r.offsetMs,
            bad: !isWipe(r) && !hitMitigated(r, target),
            wipe: isWipe(r),
            title: `${clock(r.offsetMs)} ${skillName(r.actionId, r.action)}${isWipe(r) ? `・${t("raidwide.wipe")}` : ""}`,
          },
        ]
      : [];
  });
  const bare = mine.filter((m) => m.bad).length;
  return {
    key: "mitigation",
    name: t("timeline.group.mitigation"),
    tip: `${t("person.defensiveBasis")} ${t("person.defensiveNext")}`,
    rows: [
      ...props.analysis.defensives.map((d) => ({
        key: `def-${d.actionId}`,
        name: skillName(d.actionId, d.name),
        icon: actionIcon(d.actionId),
        value:
          d.possible === undefined
            ? t("person.castCount", { n: d.uses }, d.uses)
            : t("timeline.usedOf", { uses: d.uses, possible: d.possible }),
        ticks: d.times,
        tickKind: "guard",
        extra: d.possible === undefined,
      })),
      ...(hits.length
        ? [
            {
              key: "raidwides",
              name: t("timeline.lane.raidwides"),
              value: lacking
                ? undefined
                : bare
                  ? t("timeline.bareValue", { n: bare }, bare)
                  : t("timeline.allMitigated"),
              notLogged: lacking ? t("timeline.raidwidesOld") : undefined,
              tone: bare ? ("bad" as const) : undefined,
              marks: mine,
            },
          ]
        : []),
    ],
  };
});

const dots = computed<Group | undefined>(() => {
  const d = props.analysis.dots;
  if (!d) return undefined;
  return {
    key: "dots",
    name: t("timeline.group.dots"),
    tip: t("timeline.dotsNote", { target: d.target }),
    rows: d.rows.map((r) => ({
      key: `dot-${r.statusId}`,
      name: skillName(r.actionId, ""),
      icon: actionIcon(r.actionId),
      value: `${r.uptime.toFixed(1)}%`,
      tone: r.uptime < d.target ? ("hold" as const) : undefined,
      ticks: castsOf([r.actionId]),
      tickKind: "gcd",
    })),
  };
});

// Statuses on the member: procs first, then mitigation, then the rest (shown on request), each with its uptime.
const statuses = computed<Group>(() => {
  const procs = new Map(
    (props.analysis.procs?.rows ?? []).map((r) => [r.statusId, r]),
  );
  const list = personalStatuses(
    row.value,
    mitigationNames(props.window.rows),
    Number.POSITIVE_INFINITY,
  ).list;
  const rank = (e: (typeof list)[number]) =>
    procs.has(e.effectId) ? 0 : e.mitigation ? 1 : 2;
  return {
    key: "statuses",
    name: t("timeline.group.statuses"),
    tip: t("timeline.statusesNote"),
    rows: [...list]
      .sort((a, b) => rank(a) - rank(b))
      .map((e) => {
        const p = procs.get(e.effectId);
        const lost = p ? p.dropped + p.overwritten : 0;
        return {
          key: `st-${e.effectId}`,
          name: e.name || t("noName"),
          value: p
            ? t("timeline.procValue", { n: p.gained, lost }, lost)
            : percent(e.share),
          tone: lost ? ("hold" as const) : undefined,
          title: t("timeline.statusShare", {
            name: e.name,
            share: Math.round(e.share * 100),
          }),
          bars: e.spans.map(([a, b]) => ({
            from: a,
            to: b,
            kind: e.mitigation ? "guard" : "self",
            title: `${e.name} ${clock(a)}–${clock(b)}`,
          })),
          extra: rank(e) === 2,
        };
      }),
  };
});

// Gauges rebuilt from casts: always estimates; a job the casts cannot rebuild says so.
const gaugeAmount = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(1);
const gauges = computed<Group>(() => {
  const g = props.analysis.gauges;
  const x = (at: number) =>
    span.value
      ? (Math.min(span.value, Math.max(0, at)) / span.value) * 1000
      : 0;
  const missing = !g
    ? t("person.noGauge")
    : g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level });
  return {
    key: "gauges",
    name: t("timeline.group.gauges"),
    tip: `${t("timeline.gaugesNote")} ${t("person.gaugeBasis")}`,
    rows: [
      ...(g?.tracks ?? []).map((track) => {
        const y = (v: number) => 10 - (v / track.max) * 10;
        const [first, ...rest] = track.steps;
        const amount = (n: number) =>
          track.timer
            ? t("seconds", { s: Math.round(n / 1000) })
            : gaugeAmount(n);
        return {
          key: `gauge-${track.key}`,
          name: t(`gauge.${track.key}`),
          value: amount(track.wasted),
          phrase: "timeline.gaugeValue",
          tone: track.wasted > 0 ? ("hold" as const) : undefined,
          // Nothing wasted needs no second look, so it is not set off as an estimate.
          estimate: track.wasted > 0,
          gauge: track.timer
            ? undefined
            : {
                d: `M0 ${y(first?.[1] ?? 0)}${rest.map(([at, v]) => ` H${x(at)} V${y(v)}`).join("")} H1000`,
                wastes: track.wastes.map(([at]) => at),
              },
          bars: track.down.map(([a, b]) => ({
            from: a,
            to: b,
            kind: "down",
            title: t("timeline.gaugeDown", {
              from: clock(a),
              to: clock(b),
              name: t(`gauge.${track.key}`),
            }),
          })),
        };
      }),
      ...(missing
        ? [
            {
              key: "gauge-missing",
              name: t("person.gauge"),
              notLogged: missing,
            },
          ]
        : []),
    ],
  };
});

const all = ref(false);
const groups = computed(() =>
  [
    gcd.value,
    burst.value,
    cooldowns.value,
    mitigation.value,
    dots.value,
    statuses.value,
    gauges.value,
  ]
    .filter((g): g is Group => g !== undefined)
    .map((g) => ({ ...g, rows: g.rows.filter((r) => all.value || !r.extra) }))
    .filter((g) => g.rows.length > 0),
);
const extra = computed(
  () =>
    [
      gcd.value,
      burst.value,
      cooldowns.value,
      mitigation.value,
      dots.value,
      statuses.value,
      gauges.value,
    ]
      .flatMap((g) => g?.rows ?? [])
      .filter((r) => r.extra).length,
);
// The member's party buff stretches, drawn across every lane.
const bands = computed(() =>
  mergeSpans(
    row.value.effects.filter((e) => e.party).flatMap((e) => e.spans),
    [],
  ),
);
</script>

<template>
  <div class="person-timeline">
    <PullTimeline
      ref="pull"
      v-model:range="range"
      :window="window"
      :label="label"
      :person="row.player"
      :view="view"
    >
      <template #tip>
        <br>{{ t("timeline.personNote") }}
      </template>
      <template #tools>
        <slot name="tools" />
        <span class="key"
          ><i aria-hidden="true"></i>{{ t("timeline.partyBuffs") }}</span
        >
        <span class="key"
          ><i class="held" aria-hidden="true"></i>{{
            t("timeline.legendHeld")
          }}</span
        >
        <span class="key"
          ><i class="problem" aria-hidden="true"></i>{{
            t("timeline.legendProblem")
          }}</span
        >
        <SegmentedControl
          v-if="range"
          v-model="zoom"
          :options="zoomOptions"
          :label="t('timeline.zoom')"
        />
      </template>
      <template #bands="{ left, width }">
        <i
          v-for="([ a, b ], i) in bands"
          :key="i"
          class="band"
          :style="{ left: left(a), width: width(a, b) }"
        ></i>
        <i
          v-for="([ a, b ], i) in window.downtime"
          :key="`d${i}`"
          class="band away"
          :style="{ left: left(a), width: width(a, b) }"
        ></i>
      </template>
      <template #lanes="{ left, width }">
        <template v-for="g in groups" :key="g.key">
          <span class="group">
            {{ g.name }}
            <InfoTip
              v-if="g.tip"
              :label="t('timeline.groupTip', { name: g.name })"
              >{{
                g.tip
              }}</InfoTip
            >
          </span>
          <template v-for="r in g.rows" :key="r.key">
            <span class="label row" :title="r.title ?? r.name">
              <GameIcon v-if="r.icon" :src="r.icon" :name="r.name" :size="14" />
              <span class="name">{{ r.name }}</span>
              <NotLogged v-if="r.notLogged" :reason="r.notLogged" />
              <span v-else-if="r.value" class="value" :class="r.tone">
                <Translation v-if="r.phrase" :keypath="r.phrase">
                  <template #n>
                    <EstimateMark v-if="r.estimate">{{ r.value }}</EstimateMark>
                    <template v-else>{{ r.value }}</template>
                  </template>
                </Translation>
                <EstimateMark v-else-if="r.estimate">{{
                  r.value
                }}</EstimateMark>
                <template v-else>{{ r.value }}</template>
              </span>
            </span>
            <div
              class="cell lane"
              :class="{ gauge: r.gauge }"
              aria-hidden="true"
            >
              <svg
                v-if="r.gauge"
                aria-hidden="true"
                viewBox="0 0 1000 10"
                preserveAspectRatio="none"
                :style="
                  view ? { left: left(0), width: width(0, span) } : undefined
                "
              >
                <path :d="r.gauge.d" />
              </svg>
              <b
                v-for="(bar, i) in r.bars ?? []"
                :key="`b${i}`"
                :class="bar.kind"
                :style="{
                  left: left(bar.from),
                  width: width(bar.from, bar.to),
                }"
                :title="bar.title"
              ></b>
              <i
                v-for="(at, i) in r.ticks ?? []"
                :key="`t${i}`"
                class="tick"
                :class="r.tickKind"
                :style="{ left: left(at) }"
              ></i>
              <i
                v-for="(m, i) in r.marks ?? []"
                :key="`m${i}`"
                class="hit"
                :class="{ bare: m.bad, wipe: m.wipe }"
                :style="{ left: left(m.at) }"
                :title="m.title"
              ></i>
              <i
                v-for="(at, i) in r.gauge?.wastes ?? []"
                :key="`w${i}`"
                class="waste"
                :style="{ left: left(at) }"
              ></i>
            </div>
          </template>
        </template>
      </template>
      <template #below>
        <p v-if="extra" class="more">
          <button
            type="button"
            class="btn outline small"
            :aria-expanded="all"
            @click="all = !all"
          >
            {{
              all
                ? t("timeline.fewerRows")
                : t("timeline.moreRows", { n: extra }, extra)
            }}
            <span aria-hidden="true">{{ all ? "▴" : "▾" }}</span>
          </button>
        </p>
      </template>
    </PullTimeline>
  </div>
</template>

<style scoped>
/* As the board: the row's name on the left, its number in a column on the right. */
@container (width >= 520px) {
  .person-timeline :deep(.frame) {
    --label: 200px;
    --value: 160px;
  }
}
/* A phone: as its board, the title and tools sit outside the card and only the chart is boxed. */
@media (width < 720px) {
  .person-timeline :deep(.timeline) {
    padding: 0;
    border: 0;
    background: none;
  }
  .person-timeline :deep(.frame) {
    padding: 14px 12px;
    border: var(--bw) solid var(--line);
    border-radius: 12px;
    background: var(--panel);
  }
}
.key {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
}
.key i {
  width: 14px;
  height: 10px;
  border-radius: 2px;
  background: color-mix(in srgb, var(--buff) 22%, transparent);
}
.key i.held {
  background: repeating-linear-gradient(
    135deg,
    var(--line) 0 2px,
    transparent 2px 5px
  );
}
.key i.problem {
  background: var(--bad);
}
.band {
  position: absolute;
  inset-block: 0;
  background: color-mix(in srgb, var(--buff) 12%, transparent);
}
/* The enemy away (a transition): hatched through every row. */
.band.away {
  background: repeating-linear-gradient(
    135deg,
    var(--hair) 0 4px,
    transparent 4px 8px
  );
}
.group {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: 2px;
  margin: 8px 0 0;
  padding-top: 8px;
  border-top: 1px solid var(--hair);
  font-size: 12px;
  font-weight: 600;
}
.row {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text);
  font-size: 13px;
}
.name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* In the frame's value column at the right, on the row's line. */
.value,
.row :deep(.not-logged) {
  position: absolute;
  right: 0;
  color: var(--text);
  font-size: 13px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.value.hold {
  color: var(--hold);
}
.value.bad {
  color: var(--bad);
}
.lane {
  position: relative;
  height: 20px;
  /* Both axes, as the margin needs: a mark at either end keeps its whole shape. */
  overflow: clip;
  overflow-clip-margin: 8px;
  border-bottom: 1px solid var(--hair);
  cursor: crosshair;
}
.lane b,
.lane i {
  position: absolute;
}
.lane b {
  top: 5px;
  height: 10px;
  border-radius: 2px;
}
.tick {
  top: 3px;
  width: 2px;
  height: 14px;
  margin-inline-start: -1px;
  background: var(--accent);
}
.tick.ogcd {
  background: var(--weave);
}
.tick.guard {
  background: var(--guard);
}
.tick.other {
  background: var(--muted);
}
b.run {
  top: 3px;
  height: 14px;
  border-radius: 0;
  background: var(--accent);
}
b.idle {
  top: 1px;
  height: 18px;
  border-radius: 3px;
  background: var(--bad);
}
b.weave {
  top: 18px;
  height: 2px;
  background: var(--weave);
}
/* Ready but not used: hatched, so it reads as time that went by rather than a use. */
b.held {
  background: repeating-linear-gradient(
    135deg,
    var(--line) 0 2px,
    transparent 2px 5px
  );
}
b.burst {
  background: var(--accent);
  opacity: 0.7;
}
b.missed {
  top: 5px;
  height: 4px;
  background: var(--bad);
}
b.guard {
  background: var(--guard);
  opacity: 0.6;
}
b.self {
  background: var(--self);
  opacity: 0.45;
}
b.down {
  background: var(--hold);
  opacity: 0.45;
}
.hit {
  top: 4px;
  box-sizing: border-box;
  width: 12px;
  height: 12px;
  translate: -50% 0;
  rotate: 45deg;
  border: 2px solid var(--muted);
}
.hit.bare {
  border-color: var(--bad);
  background: var(--bad);
}
.hit.wipe {
  border: none;
  background:
    linear-gradient(var(--text) 0 0) center / 100% 3px no-repeat,
    linear-gradient(var(--text) 0 0) center / 3px 100% no-repeat;
}
.gauge svg {
  position: absolute;
  inset: 2px 0;
  width: 100%;
  height: 16px;
  overflow: visible;
}
.gauge path {
  fill: none;
  stroke: var(--gauge);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.waste {
  top: 7px;
  width: 6px;
  height: 6px;
  margin-inline-start: -3px;
  border-radius: 50%;
  background: var(--hold);
}
.more {
  margin: 0;
}
/* Long in some languages: the button wraps rather than widen a narrow page. */
.more .btn {
  max-width: 100%;
  height: auto;
  white-space: normal;
  text-align: start;
}
</style>
