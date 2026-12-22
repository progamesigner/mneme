<script setup lang="ts">
import { onMounted, ref, watch } from "vue";

// A modal sheet on the inline end; Escape or a click outside closes it, and focus returns to the opener.
const props = defineProps<{
  open: boolean;
  labelledby: string;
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
const sync = () => {
  const d = dialog.value;
  if (!d) return;
  if (props.open && !d.open) d.showModal();
  else if (!props.open && d.open) d.close();
};
watch(() => props.open, sync, { flush: "post" });
onMounted(sync);
// Without closedby support, a click on the backdrop lands on the dialog element itself.
const outside = (event: MouseEvent) => {
  if (
    !("closedBy" in HTMLDialogElement.prototype) &&
    event.target === dialog.value
  )
    dialog.value?.close();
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
    @close="emit('close')"
    @click="outside"
  >
    <div v-if="slots.head" class="top"><slot name="head" /></div>
    <div class="body"><slot /></div>
    <div v-if="slots.foot" class="foot"><slot name="foot" /></div>
  </dialog>
</template>

<style scoped>
.sheet {
  box-sizing: border-box;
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
  border-radius: 16px 16px 0 0;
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
    border-radius: 16px 16px 0 0;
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
    transition:
      translate var(--motion-base) var(--ease-out),
      opacity var(--motion-base) var(--ease-out),
      overlay var(--motion-base) allow-discrete,
      display var(--motion-base) allow-discrete;
  }
  .sheet {
    --away: 100% 0;
    translate: var(--away);
  }
  .sheet.edge-bottom {
    --away: 0 100%;
  }
  .sheet[open] {
    translate: 0 0;
  }
  .sheet::backdrop {
    opacity: 0;
  }
  .sheet[open]::backdrop {
    opacity: 1;
  }
  @starting-style {
    .sheet[open] {
      translate: var(--away);
    }
    .sheet[open]::backdrop {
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
  display: grid;
  gap: 16px;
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
