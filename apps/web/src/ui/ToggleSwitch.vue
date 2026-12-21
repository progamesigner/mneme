<script setup lang="ts">
// A switch with its words: one setting on or off, such as showing names. The label is part of the hit area.
defineProps<{
  label: string;
  disabled?: boolean;
  title?: string | undefined;
}>();
const on = defineModel<boolean>({ required: true });
</script>

<template>
  <label class="switch toggle" :title="title">
    <input
      v-model="on"
      type="checkbox"
      switch
      role="switch"
      :aria-checked="on"
      :disabled="disabled"
    >
    {{ label }}
  </label>
</template>

<style scoped>
.toggle {
  min-height: var(--hit);
  color: var(--text);
}
</style>
