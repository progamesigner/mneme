<script setup lang="ts">
import { ref } from "vue";

// Asks before something that cannot be undone (deleting saved reports or shares). Cancel has focus first,
// so Enter alone never deletes; the confirm button is red.
defineProps<{ body: string; confirm: string; cancel: string }>();
const emit = defineEmits<{ confirm: [] }>();
const dialog = ref<HTMLDialogElement>();
const onClose = () => {
  if (dialog.value?.returnValue === "confirm") emit("confirm");
};
defineExpose({
  ask: () => {
    if (!dialog.value) return;
    dialog.value.returnValue = "";
    dialog.value.showModal();
  },
});
</script>

<template>
  <dialog ref="dialog" class="confirm" :aria-label="body" @close="onClose">
    <form method="dialog">
      <p>{{ body }}</p>
      <div class="buttons">
        <button type="submit" value="cancel" class="btn" autofocus>
          {{ cancel }}
        </button>
        <button type="submit" value="confirm" class="btn danger">
          {{ confirm }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.confirm {
  max-width: min(420px, calc(100vw - 32px));
  padding: 20px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--bg);
  color: var(--text);
}
.confirm:modal {
  overscroll-behavior: contain;
}
.confirm::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--overlay);
}
p {
  margin: 0 0 16px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.btn {
  min-height: var(--hit);
}
.danger {
  border-color: var(--bad);
  background: var(--bad);
  color: var(--on-accent);
  font-weight: 600;
}
.danger:hover:not(:disabled) {
  border-color: var(--bad);
  background: var(--bad);
  filter: brightness(1.08);
}
</style>
