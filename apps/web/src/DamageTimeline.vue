<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import { actionIcon } from "./icons";
import { personalAnalysis } from "./personal";
import type { EnemyCast, ReviveReport, WindowReport } from "./report";
import {
  axisTicks,
  binSeries,
  cursorInfo,
  isTap,
  mergeCasts,
  panRange,
  rangeStats,
  rankMoves,
  timelineGaps,
  windowPhases,
  zoomRange,
} from "./timeline";
import ContentCard from "./ui/ContentCard.vue";
import GameIcon from "./ui/GameIcon.vue";
import InfoTip from "./ui/InfoTip.vue";
import JobIcon from "./ui/JobIcon.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";
import ShareMeter from "./ui/ShareMeter.vue";

// The pull on one time axis: labeled lanes (DPS and boss HP, phases, enemy casts, raidwides, deaths, party buffs,
// and for one player casts, statuses and gauges) under one cursor; drag or type a range to recount it.
const props = defineProps<{
  window: WindowReport;
  label: (player: number) => string;
}>();
const emit = defineEmits<{ death: [index: number] }>();
const { t } = useI18n();
const { number, list, skillName, npcName, percent, jobName } = useFormat();

// "team" or a player number.
const who = ref<number | "team">("team");
// The selected range in ms from the window start, while dragging too; undefined when none.
const range = ref<[number, number]>();
// The shared cursor in ms from the window start; shown while the pointer is over the lanes or after a key.
const cursor = ref<number>();
const hovering = ref(false);
watch(
  () => props.window.windowId,
  () => {
    who.value = "team";
    range.value = undefined;
    cursor.value = undefined;
    hovering.value = false;
  },
);

// The range a jump selected stays marked until the range changes; each jump restarts the pulse (its key).
const focused = shallowRef<[number, number]>();
const flash = ref(0);
// range is a deep ref, so its value is a proxy; compare the raw array.
const isFocused = computed(
  () => range.value !== undefined && toRaw(range.value) === focused.value,
);
// Context around a focused stretch, so the lead-in and what follows are in view.
const FOCUS_PAD_MS = 5000;
defineExpose({
  // Shows one player's track (or the team) and keeps the range and cursor.
  choose(player: number | "team") {
    who.value = player;
  },
  // Selects [fromMs, toMs] with some context; used by advice and event links.
  focus(player: number | "team", fromMs: number, toMs: number) {
    who.value = player;
    cursor.value = Math.max(0, fromMs);
    const next: [number, number] = [
      Math.max(0, fromMs - FOCUS_PAD_MS),
      Math.min(span.value, toMs + FOCUS_PAD_MS),
    ];
    range.value = next;
    focused.value = next;
    flash.value++;
  },
});

// An enemy cast as source and action, joined by the locale's colon.
const castName = (
  c: Pick<EnemyCast, "source" | "owner" | "actionId" | "action">,
) =>
  `${npcName(c.source, c.owner)}${t("nameColon")}${skillName(c.actionId, c.action)}`;
const clock = (ms: number) =>
  `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
// Bars are capped so a long fight stays readable at 320 px.
const MAX_BARS = 150;
const W = 1000;
const H = 100;

const span = computed(() => {
  const s = props.window.series;
  return props.window.durationMs ?? (s ? s.total.length * s.bucketMs : 0);
});
// Position and width along the axis as CSS percentages; a death after the end sits at the right edge.
const left = (offsetMs: number) =>
  `${Math.min(100, Math.max(0, (offsetMs / span.value) * 100))}%`;
const width = (from: number, to: number) =>
  `${Math.max(0, ((Math.min(to, span.value) - from) / span.value) * 100)}%`;
const chart = computed(() => {
  const s = props.window.series;
  if (s === undefined || span.value <= 0) return undefined;
  const buckets =
    who.value === "team"
      ? s.total
      : (s.players.find((p) => p.player === who.value)?.buckets ??
        s.total.map(() => 0));
  const { binMs, dps } = binSeries(buckets, s.bucketMs, span.value, MAX_BARS);
  const max = Math.max(1, ...dps);
  const bars = dps.map((v, i) => {
    const from = i * binMs;
    const to = Math.min(span.value, from + binMs);
    return {
      x: (from / span.value) * W,
      width: Math.max(0, ((to - from) / span.value) * W - 1),
      height: (v / max) * H,
    };
  });
  return { binMs, max, bars };
});
// The main target's HP share at the end of each second, as a polyline over the bars.
const hpLine = computed(() => {
  const p = props.window.progress;
  if (!p?.curve || span.value <= 0) return undefined;
  const step = props.window.series?.bucketMs ?? 1000;
  const points = [`0,${H - H * ((p.curve[0] ?? p.maxHp) / p.maxHp)}`];
  p.curve.forEach((hp, i) => {
    const x = (Math.min(span.value, (i + 1) * step) / span.value) * W;
    points.push(`${x},${H - H * Math.min(1, hp / p.maxHp)}`);
  });
  return points.join(" ");
});
// Enemy cast bars in sub-lanes: each goes to the first one free at its start; past MAX_LANES they share the last.
const MAX_LANES = 4;
const casts = computed(() => {
  const ends: number[] = [];
  const bars = mergeCasts(props.window.enemyCasts).map((c) => {
    const to = c.offsetMs + Math.max(c.castMs ?? 0, 0);
    let lane = ends.findIndex((end) => end <= c.offsetMs);
    if (lane < 0)
      lane = ends.length < MAX_LANES ? ends.push(0) - 1 : MAX_LANES - 1;
    // A bar keeps its lane at least 1% of the span, so instant casts stay visible.
    ends[lane] = Math.max(to, c.offsetMs + span.value / 100);
    return {
      lane,
      left: left(c.offsetMs),
      width: `${Math.max(0.4, ((to - c.offsetMs) / span.value) * 100)}%`,
      title: `${clock(c.offsetMs)} ${castName(c)}${
        c.castMs
          ? t("timeline.castTime", { s: (c.castMs / 1000).toFixed(1) })
          : ""
      }${c.count > 1 ? ` ×${c.count}` : ""}`,
    };
  });
  return { bars, lanes: ends.length };
});
// Phases split at downtime; drawn only when there is downtime to show.
const phases = computed(() =>
  props.window.downtime.length ? windowPhases(props.window) : [],
);
// Deaths and revives; a player's view shows only that player's.
const shownDeaths = computed(() =>
  props.window.deaths
    .map((d, index) => ({ ...d, index }))
    .filter((d) => who.value === "team" || d.player === who.value),
);
const shownRevives = computed(() =>
  props.window.revives.filter(
    (r) => who.value === "team" || r.player === who.value,
  ),
);
const reviveText = (r: ReviveReport) =>
  t("timeline.revive", {
    player: props.label(r.player),
    at: clock(r.offsetMs),
  }) +
  (r.raiser === undefined || r.raiseOffsetMs === undefined
    ? t("timeline.reviveNone")
    : t("timeline.reviveBy", {
        raiser: props.label(r.raiser),
        at: clock(r.raiseOffsetMs),
      }));
const ticks = computed(() => axisTicks(span.value, 8));

// Pointer: hovering moves the cursor; dragging over the lanes selects a range (a plain click clears it).
const area = ref<HTMLElement>();
let anchor: number | undefined;
const msAtX = (clientX: number) => {
  const box = area.value?.getBoundingClientRect();
  if (!box || box.width === 0) return 0;
  return (
    Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span.value
  );
};
const msAt = (event: PointerEvent) => msAtX(event.clientX);

// Touch: one finger taps to set the cursor, drags to pan a range (or to select one when there is none); two
// fingers pinch the range around their midpoint. Positions are re-read from the layout at each event, so a resize
// or rotation between events keeps the range (it is stored in ms). Mouse and pen use the pointer code below.
type Finger = { x: number; y: number };
type Gesture =
  | {
      kind: "tap";
      x: number;
      y: number;
      at: number;
      base?: [number, number] | undefined;
    }
  | { kind: "pan"; x: number; base: [number, number] }
  | { kind: "select" }
  | {
      kind: "pinch";
      dist: number;
      centerMs: number;
      base?: [number, number] | undefined;
    }
  | { kind: "idle" };
const fingers = new Map<number, Finger>();
let gesture: Gesture | undefined;
// Pixels a finger must move before a tap turns into a pan or a selection.
const SLOP_PX = 10;
const pinchDistance = () => {
  const [a, b] = [...fingers.values()] as [Finger, Finger];
  return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
};
const touchDown = (event: PointerEvent) => {
  // Buttons and the stacked label rows are not part of the chart.
  if ((event.target as Element).closest("button, .label, .group")) return;
  const box = area.value?.getBoundingClientRect();
  if (!box || event.clientX < box.left || fingers.size >= 2) return;
  fingers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  anchor = undefined;
  const base = range.value && ([...range.value] as [number, number]);
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()] as [Finger, Finger];
    gesture = {
      kind: "pinch",
      dist: pinchDistance(),
      centerMs: msAtX((a.x + b.x) / 2),
      base,
    };
  } else {
    gesture = {
      kind: "tap",
      x: event.clientX,
      y: event.clientY,
      at: event.timeStamp,
      base,
    };
  }
};
const touchMove = (event: PointerEvent) => {
  const finger = fingers.get(event.pointerId);
  if (!finger || !gesture) return;
  finger.x = event.clientX;
  finger.y = event.clientY;
  const box = area.value?.getBoundingClientRect();
  if (gesture.kind === "pinch" && fingers.size === 2) {
    range.value = zoomRange(
      gesture.base,
      span.value,
      gesture.centerMs,
      pinchDistance() / gesture.dist,
    );
  } else if (gesture.kind === "tap") {
    if (Math.abs(event.clientX - gesture.x) < SLOP_PX) return;
    if (gesture.base) {
      gesture = { kind: "pan", x: gesture.x, base: gesture.base };
    } else {
      anchor = msAtX(gesture.x);
      gesture = { kind: "select" };
    }
  }
  if (gesture.kind !== "idle") dragging.value = true;
  if (gesture.kind === "pan" && box && box.width > 0) {
    range.value = panRange(
      gesture.base,
      span.value,
      (-(event.clientX - gesture.x) / box.width) * span.value,
    );
  } else if (gesture.kind === "select" && anchor !== undefined) {
    const at = msAtX(event.clientX);
    cursor.value = at;
    range.value = [Math.min(anchor, at), Math.max(anchor, at)];
  }
};
const touchUp = (event: PointerEvent) => {
  if (!fingers.delete(event.pointerId)) return;
  const g = gesture;
  if (g?.kind === "tap" && event.type === "pointerup") {
    if (
      isTap(event.clientX - g.x, event.clientY - g.y, event.timeStamp - g.at)
    ) {
      cursor.value = msAtX(event.clientX);
      hovering.value = true;
    }
  } else if (g?.kind === "select") {
    anchor = undefined;
    if (range.value && range.value[1] - range.value[0] < span.value / 200)
      range.value = undefined;
  }
  // After a pinch the remaining finger does nothing until all are lifted.
  gesture = fingers.size ? { kind: "idle" } : undefined;
  if (!fingers.size) dragging.value = false;
};
const down = (event: PointerEvent) => {
  if (event.pointerType === "touch") return touchDown(event);
  if ((event.target as Element).closest("button")) return;
  const box = area.value?.getBoundingClientRect();
  if (!box || event.clientX < box.left) return;
  anchor = msAt(event);
  dragging.value = true;
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  if (event.pointerType === "touch") return touchMove(event);
  const box = area.value?.getBoundingClientRect();
  hovering.value = !!box && event.clientX >= box.left;
  if (hovering.value || anchor !== undefined) cursor.value = msAt(event);
  if (anchor === undefined) return;
  const at = msAt(event);
  range.value = [Math.min(anchor, at), Math.max(anchor, at)];
};
const up = (event: PointerEvent) => {
  if (event.pointerType === "touch") return touchUp(event);
  if (anchor === undefined) return;
  move(event);
  anchor = undefined;
  dragging.value = false;
  if (range.value && range.value[1] - range.value[0] < span.value / 200)
    range.value = undefined;
};
// A finger lifting also fires pointerleave; the card it opened stays until the next tap elsewhere or a window change.
const leave = (event: PointerEvent) => {
  if (event.pointerType !== "touch") hovering.value = false;
};
// The tap card closes with a pointer press outside the chart or Escape anywhere.
const closeCard = (event: Event) => {
  if (
    event instanceof KeyboardEvent
      ? event.key === "Escape"
      : !(event.target as Element).closest(".lanes")
  )
    hovering.value = false;
};
onMounted(() => {
  document.addEventListener("pointerdown", closeCard);
  document.addEventListener("keydown", closeCard);
});
onBeforeUnmount(() => {
  document.removeEventListener("pointerdown", closeCard);
  document.removeEventListener("keydown", closeCard);
});
// Keys: arrows move the cursor by 1 s (Shift: 10 s), Home/End jump to the ends, [ and ] set the range's start and
// end at it, Escape clears the range.
const key = (event: KeyboardEvent) => {
  const at = cursor.value ?? range.value?.[0] ?? 0;
  const step = event.shiftKey ? 10000 : 1000;
  const moves: Record<string, number> = {
    ArrowLeft: at - step,
    ArrowRight: at + step,
    Home: 0,
    End: span.value,
  };
  if (event.key in moves) {
    cursor.value = Math.min(span.value, Math.max(0, moves[event.key] ?? 0));
  } else if (event.key === "[" || event.key === "]") {
    const edge = event.key === "[" ? 0 : 1;
    const next: [number, number] = range.value
      ? [...range.value]
      : [at, span.value];
    next[edge] = at;
    range.value = [Math.min(...next), Math.max(...next)];
  } else if (event.key === "Escape" && range.value) {
    range.value = undefined;
  } else return;
  event.preventDefault();
};

// What is under the cursor, for the hover card and the slider's spoken value.
const info = computed(() => {
  const at = cursor.value;
  if (at === undefined) return undefined;
  const i = cursorInfo(props.window, who.value, at);
  const near = (ms: number) => Math.abs(ms - at) <= 1500;
  return {
    at: clock(at),
    dps: number(i.dps),
    hp: i.hpShare === undefined ? undefined : percent(i.hpShare),
    deaths: shownDeaths.value
      .filter((d) => near(d.offsetMs))
      .map((d) => props.label(d.player)),
    casting: i.casting.map(castName),
    buffs: i.buffs,
    last: i.last
      ? t("timeline.cursorLast", {
          name: skillName(i.last.actionId, i.last.name),
          at: clock(i.last.offsetMs),
        })
      : undefined,
  };
});
const infoText = computed(() => {
  const i = info.value;
  if (!i) return t("timeline.noCursor");
  return [
    i.at,
    `${who.value === "team" ? t("timeline.teamDps") : "DPS"} ${i.dps}`,
    i.hp && `${t("timeline.bossHp")} ${i.hp}`,
    i.deaths.length && t("timeline.tipDeaths", { list: list(i.deaths) }),
    i.casting.length && t("timeline.cursorCasting", { list: list(i.casting) }),
    i.buffs.length && t("timeline.cursorBuffs", { list: list(i.buffs) }),
    i.last,
  ]
    .filter(Boolean)
    .join(t("partSep"));
});
// The hover card sits beside the cursor, on the side with more room.
const tipSide = computed(() =>
  (cursor.value ?? 0) > span.value * 0.6 ? "before" : "after",
);

const setEdge = (edge: 0 | 1, seconds: string) => {
  if (seconds === "") return;
  const value = Math.min(span.value, Math.max(0, Number(seconds) * 1000));
  if (!Number.isFinite(value)) return;
  const next: [number, number] = range.value
    ? [...range.value]
    : [0, span.value];
  next[edge] = value;
  range.value = [Math.min(...next), Math.max(...next)];
};
const stats = computed(() => {
  const s = props.window.series;
  if (s === undefined || range.value === undefined) return undefined;
  return rangeStats(s, span.value, range.value[0], range.value[1]);
});
// True while a drag, pan or pinch is reshaping the range; rank moves wait for it to settle.
const dragging = ref(false);
// Rank changes since the previous settled range, and a count that replays the mark's fade for each settle.
const moves = shallowRef<ReadonlyMap<number, number>>(new Map());
const settles = ref(0);
let lastOrder: number[] | undefined;
watch([stats, dragging], ([s, busy]) => {
  // Marks from the last range would sit beside numbers that are changing: clear them while dragging.
  if (busy) {
    moves.value = new Map();
    return;
  }
  const order = s?.rows.map((r) => r.player);
  moves.value = order && lastOrder ? rankMoves(lastOrder, order) : new Map();
  lastOrder = order;
  settles.value++;
});
const abbreviationOf = (player: number) =>
  props.window.rows.find((r) => r.player === player)?.abbreviation ?? "unknown";

// The chosen player's casts: one row of all GCDs, then one row per skill (GCDs, abilities, others; most cast
// first within each); rows past MAX_SKILLS are counted, not drawn.
const MAX_SKILLS = 14;
const KIND_ORDER = { gcd: 0, ogcd: 1, other: 2 } as const;
const track = computed(() => {
  if (who.value === "team") return undefined;
  const mine = personalAnalysis(props.window, who.value);
  if (mine === undefined) return undefined;
  const skills = [...mine.row.skills].sort(
    (a, b) =>
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      b.casts - a.casts ||
      a.actionId - b.actionId,
  );
  const gcds = skills.filter((k) => k.kind === "gcd");
  const all = gcds.flatMap((k) => k.times);
  // Idle gaps of at least GAP_LIST_MS and GCDs with too many abilities, drawn on the all-GCD row.
  const idle = (mine.idle?.gaps ?? []).map((g) => ({
    left: left(g.offsetMs),
    width: width(g.offsetMs, g.offsetMs + g.idleMs),
    title:
      t("timeline.idleTitle", {
        at: clock(g.offsetMs),
        s: (g.idleMs / 1000).toFixed(1),
      }) + (g.long ? t("timeline.idleLong") : ""),
  }));
  const weaves = mine.weaves.map((w) => ({
    left: left(w.fromMs),
    width: width(w.fromMs, w.toMs),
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
  }));
  // Stretches where a cooldown sat ready; every action of a shared group shows the group's.
  const held = new Map(
    mine.cooldowns.flatMap((u) => {
      const spans = u.held.map(([a, b]) => ({
        left: left(a),
        width: width(a, b),
        title: t("timeline.heldTitle", { from: clock(a), to: clock(b) }),
      }));
      return u.actionIds.map((id) => [id, spans] as const);
    }),
  );
  return {
    rows: [
      ...(gcds.length > 1
        ? [
            {
              key: "all-gcd",
              icon: undefined,
              name: t("timeline.allGcd"),
              type: "gcd",
              casts: all.length,
              held: [],
              idle,
              weaves,
              ticks: all.map(left),
            },
          ]
        : []),
      ...skills.slice(0, MAX_SKILLS).map((k) => ({
        key: `${k.pet}:${k.actionId}`,
        icon: k.pet ? undefined : actionIcon(k.actionId),
        name: skillName(k.actionId, k.name) + (k.pet ? t("pet") : ""),
        type: k.kind,
        casts: k.casts,
        held: k.pet ? [] : (held.get(k.actionId) ?? []),
        idle: [],
        weaves: [],
        ticks: k.times.map(left),
      })),
    ],
    hidden: skills.length - MAX_SKILLS,
    statuses: mine.statuses,
  };
});
// The chosen player's rebuilt job gauges: a step line per counter gauge (viewBox 1000 x 10), waste marks,
// and for a timer gauge the stretches where it had run out.
const gaugeAmount = (n: number) => (Number.isInteger(n) ? n : n.toFixed(1));
const gauges = computed(() => {
  if (who.value === "team" || span.value <= 0) return undefined;
  const g = personalAnalysis(props.window, who.value)?.gauges;
  if (!g) return undefined;
  const x = (at: number) =>
    (Math.min(span.value, Math.max(0, at)) / span.value) * 1000;
  return {
    missing:
      g.missing &&
      t(`gaugeMissing.${g.missing.key}`, { level: g.missing.level }),
    rows: g.tracks.map((track) => {
      const y = (v: number) => 10 - (v / track.max) * 10;
      const [first, ...rest] = track.steps;
      const unit = track.timer ? t("timeline.secondUnit") : "";
      const amount = (n: number) =>
        gaugeAmount(track.timer ? Math.round(n / 1000) : n);
      const name = t(`gauge.${track.key}`);
      return {
        key: track.key,
        name,
        timer: track.timer,
        d: track.timer
          ? ""
          : `M0 ${y(first?.[1] ?? 0)}${rest.map(([at, v]) => ` H${x(at)} V${y(v)}`).join("")} H1000`,
        title:
          t("timeline.gaugeGenerated", {
            name,
            n: amount(track.generated),
            unit,
          }) +
          (track.timer ? "" : t("timeline.gaugeSpent", { n: track.spent })) +
          t("timeline.gaugeWastedPart", { n: amount(track.wasted), unit }) +
          (track.shortfall > 0
            ? t("timeline.gaugeShortfall", { n: track.shortfall })
            : ""),
        wastes: track.wastes.map(([at, n]) => ({
          left: left(at),
          title: `${clock(at)} ${t("timeline.gaugeWasted", { n: amount(n), unit })}`,
        })),
        down: track.down.map(([a, b]) => ({
          left: left(a),
          width: width(a, b),
          title: t("timeline.gaugeDown", {
            from: clock(a),
            to: clock(b),
            name,
          }),
        })),
      };
    }),
  };
});
// Rows left out and why (timelineGaps), plus the gauge rows for a job without rules; listed in the tip.
const gaps = computed(() => {
  const player = who.value === "team" ? undefined : who.value;
  const keys = timelineGaps(props.window, player).map((k) => t(`gap.${k}`));
  if (player !== undefined && !gauges.value) keys.push(t("timeline.noGauge"));
  return keys;
});
const plotTitle = computed(() =>
  t("timeline.plotTitle", {
    who: who.value === "team" ? t("timeline.team") : props.label(who.value),
  }),
);
</script>

<template>
  <ContentCard
    v-if="chart"
    class="timeline"
    tag="section"
    aria-labelledby="timeline"
  >
    <header class="head">
      <h2 id="timeline" tabindex="-1">{{ t("timelineTitle") }}</h2>
      <InfoTip :label="t('timeline.tip')">
        {{
          t("timeline.legend", {
            s: chart.binMs / 1000,
            max: number(chart.max),
          })
        }}
        <template v-if="hpLine">{{ t("timeline.legendHp") }}</template>
        <br>{{ t("timeline.keys") }}
        <br>{{ t("timeline.touch") }}
        <template v-if="gaps.length">
          <br>{{ t("timeline.gaps", { list: gaps.join(t("partSep")) }) }}
        </template>
      </InfoTip>
      <select v-model="who" class="who" :aria-label="t('timeline.show')">
        <option value="team">{{ t("timeline.team") }}</option>
        <option
          v-for="row in window.rows"
          :key="row.player"
          :value="row.player"
        >
          {{ label(row.player) }}・{{ jobName(row.abbreviation) }}
        </option>
      </select>
      <span class="grow"></span>
      <slot name="tools" />
      <fieldset class="range">
        <legend class="visually-hidden">{{ t("timeline.range") }}</legend>
        <input
          type="number"
          min="0"
          :max="Math.ceil(span / 1000)"
          step="1"
          inputmode="numeric"
          :aria-label="t('timeline.rangeStart')"
          :value="range ? Math.floor(range[0] / 1000) : ''"
          :placeholder="t('timeline.start')"
          @change="setEdge(0, ($event.target as HTMLInputElement).value)"
        >
        <span aria-hidden="true">–</span>
        <input
          type="number"
          min="0"
          :max="Math.ceil(span / 1000)"
          step="1"
          inputmode="numeric"
          :aria-label="t('timeline.rangeEnd')"
          :value="range ? Math.ceil(range[1] / 1000) : ''"
          :placeholder="t('timeline.end')"
          @change="setEdge(1, ($event.target as HTMLInputElement).value)"
        >
        <span class="unit">{{ t("timeline.secondUnit") }}</span>
        <button
          v-if="range"
          type="button"
          class="btn small"
          @click="range = undefined"
        >
          {{ t("timeline.clearRange") }}
        </button>
      </fieldset>
    </header>

    <!-- The lanes act as one slider over time: arrow keys move the shared cursor. -->
    <div
      class="lanes"
      tabindex="0"
      role="slider"
      :aria-label="t('timeline.cursorLabel')"
      aria-valuemin="0"
      :aria-valuemax="Math.round(span / 1000)"
      :aria-valuenow="cursor === undefined ? 0 : Math.round(cursor / 1000)"
      :aria-valuetext="infoText"
      @pointerdown="down"
      @pointermove="move"
      @pointerup="up"
      @pointercancel="up"
      @pointerleave="leave"
      @keydown="key"
    >
      <span class="label">{{
        who === "team" ? t("timeline.lane.dps") : "DPS"
      }}</span>
      <div class="cell plot">
        <svg :viewBox="`0 0 ${W} ${H}`" preserveAspectRatio="none" role="img">
          <title>{{ plotTitle }}</title>
          <rect
            v-for="(bar, i) in chart.bars"
            :key="i"
            :x="bar.x"
            :y="H - bar.height"
            :width="bar.width"
            :height="bar.height"
          />
          <polyline v-if="hpLine" class="hp" :points="hpLine" />
        </svg>
      </div>

      <template v-if="phases.length">
        <span class="label">{{ t("timeline.lane.phases") }}</span>
        <div class="cell phases" aria-hidden="true">
          <b
            v-for="([ from, to ], i) in phases"
            :key="`p${i}`"
            :style="{ left: left(from), width: width(from, to) }"
            >P{{ i + 1 }}</b
          >
          <i
            v-for="([ from, to ], i) in window.downtime"
            :key="`d${i}`"
            :style="{ left: left(from), width: width(from, to) }"
            :title="
              t('timeline.downtimeTitle', { from: clock(from), to: clock(to) })
            "
          ></i>
        </div>
      </template>

      <template v-if="casts.lanes">
        <span class="label">{{ t("timeline.lane.casts") }}</span>
        <div
          class="cell casts"
          :style="{ height: `${casts.lanes * 10 + 4}px` }"
          aria-hidden="true"
        >
          <b
            v-for="(c, i) in casts.bars"
            :key="i"
            :style="{
              left: c.left,
              width: c.width,
              top: `${c.lane * 10 + 2}px`,
            }"
            :title="c.title"
          ></b>
        </div>
      </template>

      <template v-if="who === 'team' && window.raidwides.length">
        <span class="label">{{ t("timeline.lane.raidwides") }}</span>
        <div class="cell marks" aria-hidden="true">
          <i
            v-for="(r, i) in window.raidwides"
            :key="i"
            class="raidwide"
            :class="{ bare: r.unmitigated }"
            :style="{ left: left(r.offsetMs) }"
            :title="`${clock(r.offsetMs)} ${skillName(r.actionId, r.action)}`"
          ></i>
        </div>
      </template>

      <template v-if="shownDeaths.length || shownRevives.length">
        <span class="label">{{ t("timeline.lane.deaths") }}</span>
        <div class="cell marks">
          <button
            v-for="d in shownDeaths"
            :key="d.index"
            type="button"
            class="death"
            :style="{ left: left(d.offsetMs) }"
            :aria-label="
              t('timeline.deathMarker', {
                player: label(d.player),
                at: clock(d.offsetMs),
              })
            "
            :title="
              t('timeline.deathTitle', {
                player: label(d.player),
                at: clock(d.offsetMs),
              })
            "
            @click="emit('death', d.index)"
          ></button>
          <i
            v-for="(r, i) in shownRevives"
            :key="`r${i}`"
            class="revive"
            :style="{ left: left(r.offsetMs) }"
            :title="reviveText(r)"
            aria-hidden="true"
          ></i>
        </div>
      </template>

      <template v-for="b in window.buffBands" :key="b.name">
        <span class="label" :title="b.name">{{ b.name }}</span>
        <div class="cell bars" aria-hidden="true">
          <b
            v-for="([ from, to ], i) in b.spans"
            :key="i"
            class="buff"
            :style="{ left: left(from), width: width(from, to) }"
            :title="`${b.name} ${clock(from)}–${clock(to)}`"
          ></b>
        </div>
      </template>

      <template v-if="track">
        <span class="group">
          {{ t("timeline.lane.castsOf", { player: label(who as number) }) }}
          <InfoTip :label="t('timeline.castsTip')">{{
            t("timeline.castsNote")
          }}</InfoTip>
        </span>
        <template v-for="r in track.rows" :key="r.key">
          <span class="label skill" :title="`${r.name} · ${r.casts}`"
            ><GameIcon :src="r.icon" :name="r.name" :size="14" /><span>{{
              r.name
            }}</span></span
          >
          <div class="cell bars ticks" :class="r.type" aria-hidden="true">
            <b
              v-for="(g, i) in r.idle"
              :key="`idle${i}`"
              class="idle"
              :style="{ left: g.left, width: g.width }"
              :title="g.title"
            ></b>
            <b
              v-for="(w, i) in r.weaves"
              :key="`weave${i}`"
              class="weave"
              :style="{ left: w.left, width: w.width }"
              :title="w.title"
            ></b>
            <b
              v-for="(h, i) in r.held"
              :key="`held${i}`"
              class="held"
              :style="{ left: h.left, width: h.width }"
              :title="h.title"
            ></b>
            <i v-for="(x, i) in r.ticks" :key="i" :style="{ left: x }"></i>
          </div>
        </template>
        <p v-if="track.hidden > 0" class="more">
          {{ t("timeline.hiddenSkills", { n: track.hidden }, track.hidden) }}
        </p>
        <template v-if="track.statuses.list.length">
          <span class="group">
            {{
              t("timeline.lane.statusesOf", { player: label(who as number) })
            }}
            <InfoTip :label="t('timeline.statusesTip')">{{
              t("timeline.statusesNote")
            }}</InfoTip>
          </span>
          <template v-for="st in track.statuses.list" :key="st.effectId">
            <span
              class="label"
              :title="
                t('timeline.statusShare', {
                  name: st.name,
                  share: Math.round(st.share * 100),
                })
              "
              >{{
                st.name || t("noName")
              }}</span
            >
            <div class="cell bars" aria-hidden="true">
              <b
                v-for="([ from, to ], i) in st.spans"
                :key="i"
                :class="st.mitigation ? 'guard' : 'self'"
                :style="{ left: left(from), width: width(from, to) }"
                :title="`${st.name} ${clock(from)}–${clock(to)}`"
              ></b>
            </div>
          </template>
          <p v-if="track.statuses.hidden > 0" class="more">
            {{
              t(
                "timeline.hiddenStatuses",
                { n: track.statuses.hidden },
                track.statuses.hidden,
              )
            }}
          </p>
        </template>
        <template v-if="gauges?.rows.length">
          <span class="group">
            {{ t("timeline.lane.gaugesOf", { player: label(who as number) }) }}
            <InfoTip :label="t('timeline.gaugesTip')">{{
              t("timeline.gaugesNote")
            }}</InfoTip>
          </span>
          <template v-for="g in gauges.rows" :key="g.key">
            <span class="label" :title="g.title">{{ g.name }}</span>
            <div class="cell bars gauge" aria-hidden="true">
              <svg
                v-if="!g.timer"
                aria-hidden="true"
                viewBox="0 0 1000 10"
                preserveAspectRatio="none"
              >
                <path :d="g.d" />
              </svg>
              <b
                v-for="(d, i) in g.down"
                :key="`down${i}`"
                class="down"
                :style="{ left: d.left, width: d.width }"
                :title="d.title"
              ></b>
              <i
                v-for="(w, i) in g.wastes"
                :key="i"
                class="waste"
                :style="{ left: w.left }"
                :title="w.title"
              ></i>
            </div>
          </template>
        </template>
      </template>

      <span class="label"></span>
      <div class="cell axis" aria-hidden="true">
        <span
          v-for="ms in ticks"
          :key="ms"
          class="tick"
          :style="{ left: left(ms) }"
          >{{
            clock(ms)
          }}</span
        >
      </div>

      <!-- One layer over every lane's time column: range, cursor line and the hover card. -->
      <div ref="area" class="over" aria-hidden="true">
        <div
          v-if="range"
          :key="isFocused ? flash : 'range'"
          class="selection"
          :class="{ focused: isFocused }"
          :data-flash="isFocused ? '' : undefined"
          :style="{ left: left(range[0]), width: width(range[0], range[1]) }"
        ></div>
        <template v-if="cursor !== undefined && info">
          <div class="cursor" :style="{ left: left(cursor) }"></div>
          <div
            v-if="hovering"
            class="hover"
            :class="tipSide"
            :style="{ left: left(cursor) }"
          >
            <b class="at">{{ info.at }}</b>
            <dl>
              <dt>{{ who === "team" ? t("timeline.teamDps") : "DPS" }}</dt>
              <dd>{{ info.dps }}</dd>
              <template v-if="info.hp">
                <dt>{{ t("timeline.bossHp") }}</dt>
                <dd>{{ info.hp }}</dd>
              </template>
            </dl>
            <p v-if="info.deaths.length" class="dead">
              {{ t("timeline.tipDeaths", { list: list(info.deaths) }) }}
            </p>
            <p v-for="c in info.casting" :key="c" class="cast">{{ c }}</p>
            <p v-if="info.buffs.length" class="buffs">{{ list(info.buffs) }}</p>
            <p v-if="info.last" class="last">{{ info.last }}</p>
          </div>
        </template>
      </div>
    </div>

    <section
      v-if="stats"
      class="stats"
      aria-live="polite"
      :aria-label="t('timeline.rangeStatsTitle')"
    >
      <div class="summary">
        <span class="kicker">{{ t("timeline.rangeStatsTitle") }}</span>
        <b>{{ clock(stats.startMs) }}–{{ clock(stats.endMs) }}</b>
        <span>{{ t("timeline.teamDps") }} <b>{{ number(stats.dps) }}</b></span>
        <span
          >{{ t("timeline.damage") }} <b>{{ number(stats.damage) }}</b></span
        >
        <InfoTip :label="t('timeline.rangeTip')">{{
          t("timeline.rangeNote")
        }}</InfoTip>
      </div>
      <ScrollRegion :label="t('timeline.rangeStatsTitle')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("timeline.member") }}</th>
              <th scope="col" class="num">DPS</th>
              <th scope="col" class="num">{{ t("timeline.damage") }}</th>
              <th scope="col">{{ t("timeline.share") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in stats.rows" :key="r.player">
              <th scope="row">
                <span class="member">
                  <JobIcon
                    :abbreviation="abbreviationOf(r.player)"
                    :size="20"
                  />
                  {{ label(r.player) }}
                  <small
                    v-if="moves.get(r.player)"
                    :key="settles"
                    class="move"
                    :class="(moves.get(r.player) ?? 0) > 0 ? 'up' : 'down'"
                    ><span aria-hidden="true"
                      >{{ (moves.get(r.player) ?? 0) > 0 ? "↑" : "↓" }}{{
                        Math.abs(moves.get(r.player) ?? 0)
                      }}</span
                    ><span class="visually-hidden">{{
                      t(
                        (moves.get(r.player) ?? 0) > 0
                          ? "timeline.rankUp"
                          : "timeline.rankDown",
                        {
                          n: Math.abs(moves.get(r.player) ?? 0),
                        },
                        Math.abs(moves.get(r.player) ?? 0),
                      )
                    }}</span></small
                  >
                </span>
              </th>
              <td class="num"><b>{{ number(r.dps) }}</b></td>
              <td class="num muted">{{ number(r.damage) }}</td>
              <td>
                <ShareMeter :value="r.share" tone="accent" width="80px">{{
                  percent(r.share)
                }}</ShareMeter>
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  </ContentCard>
</template>

<style scoped>
.timeline {
  container-type: inline-size;
}
#timeline {
  scroll-margin-top: 88px;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
}
h2 {
  font-size: 15px;
  font-weight: 600;
}
h2:focus {
  outline: none;
}
.who {
  min-height: 32px;
  font-size: 13px;
}
.grow {
  flex: 1;
}
.range {
  display: flex;
  min-width: 0;
  margin: 0;
  padding: 0;
  border: 0;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
}
.range input {
  width: 4.5em;
  min-height: 30px;
  font-variant-numeric: tabular-nums;
}
.lanes {
  --label: 96px;
  position: relative;
  display: grid;
  grid-template-columns: var(--label) minmax(0, 1fr);
  align-items: center;
  row-gap: 4px;
  touch-action: pan-y;
  user-select: none;
}
.lanes:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: 4px;
}
.label {
  overflow: hidden;
  padding-inline-end: 8px;
  color: var(--muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.label.skill {
  display: flex;
  align-items: center;
  gap: 4px;
}
.label.skill span {
  overflow: hidden;
  text-overflow: ellipsis;
}
.group,
.more {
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
.more {
  margin: 0;
  padding: 0;
  border: 0;
  color: var(--muted);
  font-weight: 400;
}
.cell {
  position: relative;
  height: 14px;
  cursor: crosshair;
}
.cell b,
.cell i {
  position: absolute;
}
.plot {
  height: 150px;
  border-bottom: 1px solid var(--line);
}
.plot svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}
.plot rect {
  fill: var(--accent);
  opacity: 0.55;
}
.plot .hp {
  fill: none;
  stroke: var(--text);
  stroke-width: 1.5;
  vector-effect: non-scaling-stroke;
}
.phases {
  height: 20px;
}
.phases b {
  top: 0;
  bottom: 0;
  box-sizing: border-box;
  padding-inline-start: 6px;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 4px;
  background: var(--raise);
  font-size: 12px;
  line-height: 18px;
}
.phases i {
  top: 0;
  bottom: 0;
  background: repeating-linear-gradient(
    -45deg,
    var(--hair) 0 3px,
    transparent 3px 6px
  );
}
.casts b {
  height: 8px;
  border-radius: 2px;
  background: var(--muted);
  opacity: 0.8;
}
.marks {
  height: 16px;
}
.raidwide,
.revive {
  top: 2px;
  width: 10px;
  height: 10px;
  translate: -50% 0;
  rotate: 45deg;
  background: var(--muted);
}
.raidwide.bare {
  background: var(--bad);
}
.revive {
  background: var(--good);
}
.death {
  position: absolute;
  top: 1px;
  width: 14px;
  height: 14px;
  translate: -50% 0;
  border-radius: 50%;
  background: var(--bad);
}
.death:hover,
.death:focus-visible {
  outline: 2px solid var(--text);
  outline-offset: 1px;
}
/* A larger hit area than the dot, for touch. */
.death::before {
  content: "";
  position: absolute;
  inset: -8px;
}
.bars b {
  top: 2px;
  height: 10px;
  border-radius: 2px;
}
.buff {
  background: var(--gold);
  opacity: 0.7;
}
.guard {
  background: var(--guard);
  opacity: 0.6;
}
.self {
  background: var(--self);
  opacity: 0.45;
}
.ticks {
  border-bottom: 1px solid var(--hair);
}
.ticks i {
  top: 1px;
  width: 2px;
  height: 12px;
  margin-inline-start: -1px;
  background: var(--accent);
}
.ticks.ogcd i {
  background: var(--weave);
}
.ticks.other i {
  background: var(--muted);
}
.ticks b.idle {
  background: var(--bad);
  opacity: 0.35;
}
.ticks b.weave {
  top: 12px;
  height: 2px;
  background: var(--weave);
}
.ticks b.held {
  background: var(--hold);
  opacity: 0.45;
}
.gauge svg {
  position: absolute;
  inset: 1px 0;
  width: 100%;
  height: 12px;
  overflow: visible;
}
.gauge path {
  fill: none;
  stroke: var(--gauge);
  stroke-width: 1.5px;
  vector-effect: non-scaling-stroke;
}
.gauge b.down {
  background: var(--alert);
  opacity: 0.45;
}
.gauge i.waste {
  top: 2px;
  width: 6px;
  height: 6px;
  margin-inline-start: -3px;
  border-radius: 50%;
  background: var(--alert);
}
.axis {
  height: 16px;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}
.tick {
  position: absolute;
  translate: -50% 0;
}
.tick:first-child {
  translate: 0;
}
.over {
  position: absolute;
  inset: 0 0 0 var(--label);
  pointer-events: none;
}
.selection {
  position: absolute;
  inset-block: 0;
  background: var(--select);
  border-inline: 1px solid var(--accent);
  /* A range a jump selected: a thicker edge says "this is it" without motion; with motion it also pulses twice. */
  &.focused {
    border-inline-width: 3px;
    @media (prefers-reduced-motion: no-preference) {
      /* Opacity of a ring layer keeps the pulse on the compositor. */
      &::after {
        content: "";
        position: absolute;
        inset: 0;
        box-shadow: inset 0 0 0 3px var(--accent);
        opacity: 0;
        animation: focus-pulse 600ms var(--ease-out) 2;
      }
    }
  }
}
@keyframes focus-pulse {
  50% {
    opacity: 1;
  }
}
.cursor {
  position: absolute;
  inset-block: 0;
  border-inline-start: 1px dashed var(--text);
  opacity: 0.6;
}
.hover {
  position: absolute;
  top: 8px;
  z-index: 3;
  display: grid;
  gap: 4px;
  width: max-content;
  max-width: 260px;
  margin-inline: 10px;
  padding: 10px 12px;
  background: var(--panel);
  border: 1px solid var(--line);
  border-radius: 8px;
  box-shadow: 0 6px 20px rgb(0 0 0 / 0.18);
  font-size: 12px;
}
.hover.before {
  translate: calc(-100% - 20px) 0;
}
.hover p {
  margin: 0;
}
.at {
  font-size: 13px;
  font-variant-numeric: tabular-nums;
}
.hover dl {
  display: grid;
  grid-template-columns: auto auto;
  gap: 2px 12px;
  margin: 0;
}
.hover dt {
  color: var(--muted);
}
.hover dd {
  margin: 0;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  text-align: end;
}
.dead {
  color: var(--bad);
  font-weight: 600;
}
.cast::before {
  content: "◆ ";
  color: var(--muted);
}
.buffs {
  color: var(--gold);
}
.last {
  color: var(--muted);
}
/* A member's rank change since the last settled range; with motion its tint fades in once. */
.move {
  font-weight: 700;
  &.up {
    color: var(--good);
  }
  &.down {
    color: var(--muted);
  }
  @media (prefers-reduced-motion: no-preference) {
    animation: move-in var(--motion-base) var(--ease-out);
  }
}
@keyframes move-in {
  from {
    opacity: 0;
  }
}
.stats {
  display: grid;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--hair);
}
.summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  color: var(--muted);
  font-size: 13px;
}
.summary b {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}
.kicker {
  color: var(--accent);
  font-size: 12px;
  font-weight: 600;
}
.member {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
/* Under 520 px of card width a label gets a row of its own above its lane, so it keeps its whole text. */
@container (width < 520px) {
  .lanes {
    --label: 0px;
    grid-template-columns: minmax(0, 1fr);
    row-gap: 2px;
  }
  .label {
    padding-block-start: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  /* The label rows sit above the range and cursor overlay, so it only crosses the lanes. */
  .label,
  .group,
  .more {
    position: relative;
    z-index: 1;
    background: var(--panel);
  }
  .label:empty {
    display: none;
  }
  .plot {
    height: 110px;
  }
}
</style>
