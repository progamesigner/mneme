<script setup lang="ts">
// Moving sideways within one level (the pulls of a fight, the members of a pull): ‹, the list, ›.
// The list in the slot keeps the order of the level above, so › always goes where the reader expects.
defineProps<{
  prevLabel: string;
  nextLabel: string;
  hasPrev: boolean;
  hasNext: boolean;
}>();
const emit = defineEmits<{ prev: []; next: [] }>();
defineSlots<{ default: () => unknown }>();
</script>

<template>
  <div class="switch-list">
    <button
      type="button"
      class="btn icon step"
      :aria-label="prevLabel"
      :disabled="!hasPrev"
      @click="emit('prev')"
    >
      <span aria-hidden="true">‹</span>
    </button>
    <div class="items"><slot /></div>
    <button
      type="button"
      class="btn icon step"
      :aria-label="nextLabel"
      :disabled="!hasNext"
      @click="emit('next')"
    >
      <span aria-hidden="true">›</span>
    </button>
  </div>
</template>

<style scoped>
.switch-list {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.step {
  width: var(--hit);
  min-height: var(--hit);
  font-size: 20px;
}
.items {
  flex: 1;
  min-width: 0;
}
</style>
