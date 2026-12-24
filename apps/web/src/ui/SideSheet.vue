<script setup lang="ts">
import { onMounted, ref, watch } from "vue";

// A modal sheet on the inline end; Escape or a click outside closes it, and focus returns to the opener.
const props = defineProps<{
  open: boolean;
  labelledby: string;
  // A title makes the head: the title, then a close button in the words of closeLabel.
  title?: string;
  closeLabel?: string;
  // "bottom" slides up from the bottom edge, within thumb reach on phones; "auto" does so only on a phone.
  edge?: "end" | "bottom" | "auto";
}>();
const emit = defineEmits<{ close: [] }>();
const slots = defineSlots<{
  default?: () => unknown;
  head?: () => unknown;
  foot?: () => unknown;
}>();
const dialog = ref<HTMLDialogElement>();
const closer = ref<HTMLButtonElement>();
defineExpose({ focusClose: () => closer.value?.focus() });

let supportsDisplayTransition: boolean | undefined;
function canTransitionDisplay(): boolean {
  if (supportsDisplayTransition !== undefined) return supportsDisplayTransition;
  if (
    !globalThis.CSS?.supports?.("transition-behavior", "allow-discrete") ||
    !document.body
  )
    return false;
  const probe = document.createElement("div");
  probe.style.cssText =
    "transition: display 1s allow-discrete !important; display: block;";
  document.body.appendChild(probe);
  getComputedStyle(probe).display;
  probe.style.display = "none";
  supportsDisplayTransition = getComputedStyle(probe).display === "block";
  probe.remove();
  return supportsDisplayTransition;
}
const supportsTopLayerExit = () =>
  Boolean(globalThis.CSS?.supports?.("overlay", "auto")) &&
  canTransitionDisplay();

// Browsers without overlay or discrete display transitions need data-closing to animate out before close().
async function closeSheet(d: HTMLDialogElement) {
  if (!d.open || d.hasAttribute("data-closing")) return;
  if (
    !supportsTopLayerExit() &&
    typeof d.getAnimations === "function" &&
    !matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    d.setAttribute("data-closing", "");
    const animations = d.getAnimations({ subtree: true });
    if (animations.length > 0) {
      await Promise.race([
        Promise.allSettled(animations.map((a) => a.finished)),
        new Promise((r) => setTimeout(r, 500)),
      ]);
    }
    if (!d.hasAttribute("data-closing")) return;
    d.removeAttribute("data-closing");
  }
  if (d.open) d.close();
}

const sync = () => {
  const d = dialog.value;
  if (!d) return;
  if (props.open) {
    d.removeAttribute("data-closing");
    if (!d.open) d.showModal();
  } else if (d.open) {
    void closeSheet(d);
  }
};
watch(() => props.open, sync, { flush: "post" });
onMounted(sync);
const onCancel = (event: Event) => {
  const d = dialog.value;
  if (!d || supportsTopLayerExit()) return;
  event.preventDefault();
  void closeSheet(d);
};
// Without closedby support, a click on the backdrop lands on the dialog element itself.
const outside = (event: MouseEvent) => {
  const d = dialog.value;
  if (d && !("closedBy" in HTMLDialogElement.prototype) && event.target === d)
    void closeSheet(d);
};
</script>

<template>
  <!-- biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively -->
  <dialog
    ref="dialog"
    class="sheet"
    :class="`edge-${edge ?? 'end'}`"
    closedby="any"
    :aria-labelledby="labelledby"
    @cancel="onCancel"
    @close="emit('close')"
    @click="outside"
  >
    <div v-if="slots.head || title !== undefined" class="top">
      <slot name="head">
        <div class="across">
          <h2 :id="labelledby" class="section grow">{{ title }}</h2>
          <button
            ref="closer"
            type="button"
            class="btn icon square"
            :aria-label="closeLabel"
            @click="emit('close')"
          >
            ✕
          </button>
        </div>
      </slot>
    </div>
    <div class="body down gap-16"><slot /></div>
    <div v-if="slots.foot" class="foot"><slot name="foot" /></div>
  </dialog>
</template>

<style scoped>
.sheet {
  /* 100% of the viewport leaves out a classic scrollbar; 100vw would push the sheet under it. */
  width: min(520px, 100%);
  max-width: 100%;
  height: 100dvh;
  max-height: 100dvh;
  margin: 0;
  margin-inline-start: auto;
  padding: 0;
  border: 0;
  border-inline-start: var(--bw) solid var(--line);
  background: var(--panel);
  color: var(--text);
  overflow-y: auto;
  overscroll-behavior: contain;
}
/* top: auto lets the dialog's height follow its content while it stays at the bottom edge. */
.sheet.edge-bottom {
  width: 100%;
  inset-block-start: auto;
  height: auto;
  max-height: min(80dvh, 640px);
  margin: auto 0 0;
  border-inline-start: 0;
  border-block-start: var(--bw) solid var(--line);
  border-radius: var(--r) var(--r) 0 0;
  padding-bottom: env(safe-area-inset-bottom, 0px);
}
/* The same as bottom, on a phone; the width matches where the top bar stops sticking. */
@media (width < 720px) {
  .sheet.edge-auto {
    width: 100%;
    inset-block-start: auto;
    height: auto;
    max-height: 90dvh;
    margin: auto 0 0;
    border-inline-start: 0;
    border-block-start: var(--bw) solid var(--line);
    border-radius: var(--r) var(--r) 0 0;
    padding-bottom: env(safe-area-inset-bottom, 0px);
  }
}
.sheet::backdrop {
  background: var(--overlay);
}
/* It slides in from its edge and back out, the backdrop fading with it; without support it simply appears. */
@media (prefers-reduced-motion: no-preference) {
  .sheet,
  .sheet::backdrop {
    transition-property: translate, opacity, overlay, display;
    transition-duration: var(--motion-base);
    transition-timing-function: var(--ease-out);
    transition-behavior: allow-discrete;
  }
  .sheet {
    --away: 100% 0;
    translate: var(--away);
  }
  .sheet.edge-bottom {
    --away: 0 100%;
  }
  .sheet[open]:not([data-closing]) {
    translate: 0 0;
  }
  .sheet::backdrop {
    opacity: 0;
  }
  .sheet[open]:not([data-closing])::backdrop {
    opacity: 1;
  }
  @starting-style {
    .sheet[open]:not([data-closing]) {
      translate: var(--away);
    }
    .sheet[open]:not([data-closing])::backdrop {
      opacity: 0;
    }
  }
}
@media (prefers-reduced-motion: no-preference) and (width < 720px) {
  .sheet.edge-auto {
    --away: 0 100%;
  }
}
.body {
  padding: clamp(16px, 4vw, 24px);
}
/* The header and footer span the sheet with a rule between them and the body; the footer stays in view. */
.top,
.foot {
  padding: 12px clamp(16px, 4vw, 24px);
  background: var(--panel);
}
.top {
  border-bottom: var(--bw) solid var(--line);
}
.foot {
  position: sticky;
  bottom: 0;
  border-top: var(--bw) solid var(--line);
}
/* A full-height sheet keeps its footer at the bottom even when the body is short. */
.sheet:not(.edge-bottom) {
  display: none;
  flex-direction: column;
}
.sheet:not(.edge-bottom)[open] {
  display: flex;
}
.sheet:not(.edge-bottom) .body {
  flex: 1 0 auto;
  align-content: start;
}
</style>
