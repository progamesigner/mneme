<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  toRaw,
  useId,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import {
  clock,
  isTap,
  moveEdge,
  panRange,
  scaleOf,
  timelineKey,
  type View,
  zoomRange,
} from "../timeline";
import InfoTip from "../ui/InfoTip.vue";

// The frame every timeline shares: the heading with the range chip, labeled lanes (the slot, a label then a
// cell per lane) over one time axis, the cursor, and a range chosen by dragging, by its two handles, by keys or by
// touch. Ticks and marks sit at their share of the span, so they line up with each other.
const props = defineProps<{
  spanMs: number;
  // What the cursor is over, read out as the slider's value.
  valueText: string;
  // The heading's (i): what the lanes show.
  tip: string;
  // The stretch the axis shows when zoomed in; the whole span when undefined.
  view?: View | undefined;
}>();
// The chosen range in ms from the window start, while dragging too; undefined when none.
const range = defineModel<[number, number] | undefined>("range", {
  required: true,
});
// The shared cursor in ms from the window start.
const cursor = defineModel<number | undefined>("cursor", { required: true });
// True while the pointer is over the lanes (or a tap opened the card): the hover slot shows.
const hovering = ref(false);
const slots = defineSlots<{
  default: () => unknown;
  above?: () => unknown;
  tools?: () => unknown;
  tip?: () => unknown;
  hover?: (p: { side: "before" | "after" }) => unknown;
  // Marks across every lane behind the range, such as party buff stretches.
  bands?: () => unknown;
  // A line under the card, clear of the lanes and the axis.
  below?: () => unknown;
  // The card's last row, under the axis: it opens more lanes (lanes is their element's id).
  fold?: (p: { lanes: string }) => unknown;
}>();
const lanesId = useId();
const { t } = useI18n();

const scale = computed(() => scaleOf(props.spanMs, props.view));
const left = (ms: number) => scale.value.left(ms);
const width = (from: number, to: number) => scale.value.width(from, to);
const ticks = computed(() => scale.value.ticks(8));
const rangeText = computed(() =>
  range.value ? `${clock(range.value[0])}–${clock(range.value[1])}` : "",
);

// A range a jump selected stays marked until the range changes; each jump restarts the pulse (its key).
const focused = shallowRef<[number, number]>();
const flash = ref(0);
const isFocused = computed(
  () => range.value !== undefined && toRaw(range.value) === focused.value,
);
defineExpose({
  // Marks the range just set from outside (a key card, an event) so the eye finds it.
  mark() {
    focused.value = range.value && toRaw(range.value);
    flash.value++;
  },
});

// Pointer: hovering moves the cursor; dragging over the lanes selects a range (a plain click clears it).
const area = ref<HTMLElement>();
let anchor: number | undefined;
const msAtX = (clientX: number) => {
  const box = area.value?.getBoundingClientRect();
  if (!box || box.width === 0) return 0;
  return scale.value.at((clientX - box.left) / box.width);
};
// True while a drag, pan or pinch is reshaping the range.
const dragging = ref(false);

// Touch: one finger taps to set the cursor, drags to pan a range (or to select one when there is none); two
// fingers pinch the range around their midpoint. Mouse and pen use the pointer code below.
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
      props.spanMs,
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
      props.spanMs,
      (-(event.clientX - gesture.x) / box.width) * scale.value.length,
    );
  } else if (gesture.kind === "select" && anchor !== undefined) {
    const at = msAtX(event.clientX);
    cursor.value = at;
    range.value = [Math.min(anchor, at), Math.max(anchor, at)];
  }
};
const tooShort = () =>
  range.value !== undefined &&
  range.value[1] - range.value[0] < props.spanMs / 200;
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
    if (tooShort()) range.value = undefined;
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
  anchor = msAtX(event.clientX);
  dragging.value = true;
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
};
const move = (event: PointerEvent) => {
  if (event.pointerType === "touch") return touchMove(event);
  const box = area.value?.getBoundingClientRect();
  hovering.value = !!box && event.clientX >= box.left;
  if (hovering.value || anchor !== undefined)
    cursor.value = msAtX(event.clientX);
  if (anchor === undefined) return;
  const at = msAtX(event.clientX);
  range.value = [Math.min(anchor, at), Math.max(anchor, at)];
};
const up = (event: PointerEvent) => {
  if (event.pointerType === "touch") return touchUp(event);
  if (anchor === undefined) return;
  move(event);
  anchor = undefined;
  dragging.value = false;
  if (tooShort()) range.value = undefined;
};
// A finger lifting also fires pointerleave; the card it opened stays until the next tap elsewhere.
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
const key = (event: KeyboardEvent) => {
  const next = timelineKey(
    event.key,
    event.shiftKey,
    { cursor: cursor.value, range: range.value },
    props.spanMs,
  );
  if (!next) return;
  event.preventDefault();
  cursor.value = next.cursor;
  range.value = next.range && [...next.range];
};

// The handles: drag one end, or focus it and move it with the arrows (Shift: 10 s), Home and End.
let grip: 0 | 1 | undefined;
const gripDown = (edge: 0 | 1, event: PointerEvent) => {
  grip = edge;
  dragging.value = true;
  (event.currentTarget as Element).setPointerCapture(event.pointerId);
  event.preventDefault();
};
const gripMove = (event: PointerEvent) => {
  if (grip === undefined || !range.value) return;
  range.value = moveEdge(range.value, grip, msAtX(event.clientX), props.spanMs);
  cursor.value = range.value[grip];
};
const gripUp = () => {
  grip = undefined;
  dragging.value = false;
};
const gripKey = (edge: 0 | 1, event: KeyboardEvent) => {
  const r = range.value;
  if (!r) return;
  const step = event.shiftKey ? 10000 : 1000;
  const to: Record<string, number> = {
    ArrowLeft: r[edge] - step,
    ArrowDown: r[edge] - step,
    ArrowRight: r[edge] + step,
    ArrowUp: r[edge] + step,
    Home: 0,
    End: props.spanMs,
  };
  if (event.key === "Escape") clear();
  else if (event.key in to)
    range.value = moveEdge(r, edge, to[event.key] ?? 0, props.spanMs);
  else return;
  event.preventDefault();
};
// Clearing removes the handles and the ✕, so focus goes back to the lanes.
const lanes = ref<HTMLElement>();
const clear = () => {
  range.value = undefined;
  lanes.value?.focus();
};
// The hover card sits beside the cursor, on the side with more room.
const side = computed(() =>
  (cursor.value ?? 0) - scale.value.from > scale.value.length * 0.6
    ? "before"
    : "after",
);
watch(
  () => [props.spanMs, props.view],
  () => {
    hovering.value = false;
  },
);
</script>

<template>
  <section class="timeline" aria-labelledby="timeline">
    <header class="head">
      <span class="diamond" aria-hidden="true"></span>
      <h2 id="timeline" tabindex="-1">{{ t("timelineTitle") }}</h2>
      <InfoTip :label="tip"><slot name="tip" /></InfoTip>
      <span class="rule" aria-hidden="true"></span>
      <slot name="tools" />
      <span v-if="range" class="chip">
        <span>{{ t("timeline.only", { range: rangeText }) }}</span>
        <button
          type="button"
          class="clear"
          :aria-label="t('timeline.clearRange')"
          @click="clear"
        >
          <span aria-hidden="true">✕</span>
        </button>
      </span>
      <span v-else class="hint"
        ><span aria-hidden="true">↔</span> {{ t("timeline.dragHint") }}</span
      >
    </header>
    <slot name="above" />
    <div class="frame">
      <div class="plot">
        <!-- The lanes act as one slider over time: arrow keys move the shared cursor. -->
        <div
          :id="lanesId"
          ref="lanes"
          class="lanes"
          tabindex="0"
          role="slider"
          :aria-label="t('timeline.cursorLabel')"
          aria-valuemin="0"
          :aria-valuemax="Math.round(spanMs / 1000)"
          :aria-valuenow="cursor === undefined ? 0 : Math.round(cursor / 1000)"
          :aria-valuetext="valueText"
          @pointerdown="down"
          @pointermove="move"
          @pointerup="up"
          @pointercancel="up"
          @pointerleave="leave"
          @keydown="key"
        >
          <slot />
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
          <div v-if="slots.bands" class="bands" aria-hidden="true">
            <slot name="bands" />
          </div>
          <div ref="area" class="over" aria-hidden="true">
            <div class="clip">
              <div
                v-if="range"
                :key="isFocused ? flash : 'range'"
                class="selection"
                :class="{ focused: isFocused }"
                :style="{
                  left: left(range[0]),
                  width: width(range[0], range[1]),
                }"
              ></div>
              <div
                v-if="cursor !== undefined"
                class="cursor"
                :style="{ left: left(cursor) }"
              ></div>
            </div>
            <template v-if="cursor !== undefined">
              <div
                v-if="hovering && slots.hover"
                class="hover"
                :class="side"
                :style="{ left: left(cursor) }"
              >
                <slot name="hover" :side="side" />
              </div>
            </template>
          </div>
        </div>
        <div v-if="range" class="grips">
          <span
            v-for="edge in [0, 1] as const"
            :key="edge"
            class="grip"
            :class="edge ? 'end' : 'start'"
            role="slider"
            tabindex="0"
            :aria-label="t(edge ? 'timeline.rangeEnd' : 'timeline.rangeStart')"
            aria-valuemin="0"
            :aria-valuemax="Math.round(spanMs / 1000)"
            :aria-valuenow="Math.round(range[edge] / 1000)"
            :aria-valuetext="clock(range[edge])"
            :style="{ left: left(range[edge]) }"
            @pointerdown="gripDown(edge, $event)"
            @pointermove="gripMove"
            @pointerup="gripUp"
            @pointercancel="gripUp"
            @keydown="gripKey(edge, $event)"
            ><span aria-hidden="true"></span></span
          >
        </div>
      </div>
      <slot name="fold" :lanes="lanesId" />
    </div>
    <slot name="below" />
  </section>
</template>

<style scoped>
/* As the boards: the title, its tools and the chips above the card; the card holds only the lanes. */
.timeline {
  container-type: inline-size;
  display: grid;
  gap: 12px;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 10px;
  min-height: var(--hit);
}
.diamond {
  width: 8px;
  height: 8px;
  background: var(--gold);
  clip-path: polygon(50% 0, 100% 50%, 50% 100%, 0 50%);
}
h2 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  letter-spacing: 0.04em;
  scroll-margin-top: 88px;
}
h2:focus {
  outline: none;
}
.rule {
  flex: 1 1 24px;
  height: 1px;
  background: var(--line);
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  padding-inline: 14px 2px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--on-accent);
  font-size: 14px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}
/* The ✕ looks small; its hit area is the full 44 px. */
.clear {
  position: relative;
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  margin: 4px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: color-mix(in srgb, var(--on-accent) 22%, transparent);
  color: inherit;
  font-size: 13px;
}
.clear::before {
  content: "";
  position: absolute;
  inset: -8px;
}
.hint {
  color: var(--muted);
  font-size: 13px;
}
.frame {
  --label: 108px;
  /* A column after the lanes for each row's number; a timeline that has one sets it. */
  --value: 0px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: 12px;
}
/* The lanes, scale and range grips; a row that opens more of the card sits under it, outside its padding. */
.plot {
  position: relative;
  padding: 16px 20px;
}
.frame > :slotted(*) {
  padding-inline: 20px;
  border-top: 1px solid var(--hair);
  border-radius: 0 0 12px 12px;
}
/* A phone: one card around the title and the lanes. */
@media (width < 720px) {
  .timeline {
    padding: 14px 16px;
    background: var(--panel);
    border: var(--bw) solid var(--line);
    border-radius: 12px;
  }
  .frame {
    border: 0;
  }
  .plot {
    padding: 0;
  }
  .frame > :slotted(*) {
    padding-inline: 12px;
  }
}
.lanes {
  position: relative;
  isolation: isolate;
  display: grid;
  grid-template-columns: var(--label) minmax(0, 1fr);
  align-items: center;
  row-gap: 6px;
  padding-inline-end: var(--value);
  touch-action: pan-y;
  user-select: none;
}
.lanes:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 4px;
  border-radius: 4px;
}
.lanes :slotted(.label),
.label {
  overflow: hidden;
  padding-inline-end: 8px;
  color: var(--muted);
  font-size: 12px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cell {
  position: relative;
  height: 14px;
  cursor: crosshair;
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
  inset: 0 var(--value) 0 var(--label);
  pointer-events: none;
}
/* Marks across every lane, label rows included, so a stretch reads as one band at any width. */
/* Under the lanes, so bars and marks stay whole over the party buff and transition backgrounds. */
.bands {
  position: absolute;
  inset: 0 var(--value) 20px var(--label);
  z-index: -1;
  overflow: clip;
  pointer-events: none;
}
/* In a zoomed view the range and the bands can reach past the axis; they stop at its ends. */
.clip {
  position: absolute;
  inset: 0;
  overflow: clip;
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
  box-sizing: border-box;
  width: 220px;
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
/* The handles ride on the range's edges; each is a 44 px target around a slim grip. */
.grips {
  position: absolute;
  inset: 0 var(--value) 20px var(--label);
  pointer-events: none;
}
.grip {
  position: absolute;
  top: 50%;
  display: grid;
  place-items: center;
  width: var(--hit);
  height: var(--hit);
  translate: -50% -50%;
  cursor: ew-resize;
  pointer-events: auto;
  touch-action: none;
}
.grip span {
  width: 12px;
  height: 32px;
  border: 2px solid var(--accent);
  border-radius: 6px;
  background: var(--panel);
  box-shadow:
    inset 3px 0 0 -1px var(--panel),
    inset 5px 0 0 -1px var(--accent);
}
.grip:focus-visible {
  outline: none;
}
.grip:focus-visible span {
  outline: 2px solid var(--text);
  outline-offset: 2px;
}
/* Under 520 px of card width a label gets a row of its own above its lane, so it keeps its whole text. */
@container (width < 520px) {
  .frame {
    --label: 0px;
    --value: 0px;
  }
  .lanes {
    grid-template-columns: minmax(0, 1fr);
    row-gap: 2px;
  }
  .lanes :slotted(.label) {
    padding-block-start: 6px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  /* The label rows sit above the range and cursor overlay; the background bands run through them. */
  .lanes :slotted(.label),
  .lanes :slotted(.group),
  .lanes :slotted(.more) {
    position: relative;
    z-index: 1;
    overflow: visible;
  }
  .label:empty {
    display: none;
  }
}
</style>
