<script setup lang="ts">
import { useId } from "vue";

// Segmented buttons: one choice out of a few that changes the same view (which number a table compares, how
// long a link lasts). Native radios, so arrow keys move and choose and Tab leaves. Many choices need a <select>.
defineProps<{
  options: readonly { key: string; label: string }[];
  label: string;
}>();
const model = defineModel<string>({ required: true });
const name = useId();
</script>

<template>
  <fieldset class="segmented">
    <legend class="visually-hidden">{{ label }}</legend>
    <label v-for="o in options" :key="o.key" class="segment">
      <input
        v-model="model"
        class="visually-hidden"
        type="radio"
        :name="name"
        :value="o.key"
      >
      {{ o.label }}
    </label>
  </fieldset>
</template>

<style scoped>
.segmented {
  display: inline-flex;
  flex-wrap: wrap;
  margin: 0;
  padding: 3px;
  border: 1px solid var(--line);
  border-radius: var(--r-in);
  background: var(--raise);
}
.segment {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-height: 38px;
  padding: 0 12px;
  border-radius: var(--r-in);
  color: var(--muted);
  font-size: var(--fs-body);
  cursor: pointer;
}
/* 38 px drawn inside the 3 px frame reaches --hit together with it. */
.segment::after {
  content: "";
  position: absolute;
  inset: -3px 0;
}
.segment:hover {
  color: var(--text);
}
.segment:has(:checked) {
  background: var(--panel);
  color: var(--accent);
  font-weight: 600;
}
.segment:has(:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
</style>
