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
    <div class="body"><slot /></div>
  </dialog>
</template>

<style scoped>
.sheet {
  box-sizing: border-box;
  /* 100% of the viewport leaves out a classic scrollbar; 100vw would push the sheet under it. */
  width: min(560px, 100%);
  max-width: 100%;
  height: 100dvh;
  max-height: 100dvh;
  margin: 0;
  margin-inline-start: auto;
  padding: 0;
  border: 0;
  border-inline-start: var(--bw) solid var(--line);
  background: var(--bg);
  color: var(--text);
  overflow-y: auto;
  overscroll-behavior: contain;
}
.sheet.edge-bottom {
  width: 100%;
  height: fit-content;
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
    height: fit-content;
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
.body {
  display: grid;
  gap: 16px;
  padding: clamp(16px, 4vw, 24px);
}
</style>
