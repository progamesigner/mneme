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
  <dialog
    ref="dialog"
    class="modal confirm"
    :aria-label="body"
    @close="onClose"
  >
    <form method="dialog" class="down gap-16">
      <p>{{ body }}</p>
      <div class="buttons">
        <button type="submit" value="cancel" class="btn tall" autofocus>
          {{ cancel }}
        </button>
        <button type="submit" value="confirm" class="btn tall danger filled-in">
          {{ confirm }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.confirm {
  max-width: min(420px, calc(100vw - 32px));
  padding: 16px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
</style>
