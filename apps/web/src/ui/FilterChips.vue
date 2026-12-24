<script setup lang="ts">
import type { Role } from "../roles";

// Filter chips: any number on at once, each shows or hides one kind of thing. Each is a toggle button;
// an on chip also says so with a ✓, not by color alone. A player's chip has their role's color as a small
// square, and detail (their job) only for screen readers, to keep chips short.
defineProps<{
  options: readonly {
    key: string;
    label: string;
    role?: Role | undefined;
    detail?: string | undefined;
  }[];
  label: string;
}>();
const model = defineModel<readonly string[]>({ required: true });
const flip = (key: string) => {
  model.value = model.value.includes(key)
    ? model.value.filter((k) => k !== key)
    : [...model.value, key];
};
</script>

<template>
  <fieldset class="chips">
    <legend class="visually-hidden">{{ label }}</legend>
    <button
      v-for="o in options"
      :key="o.key"
      type="button"
      class="chip hit"
      :aria-pressed="model.includes(o.key)"
      @click="flip(o.key)"
    >
      <span v-if="model.includes(o.key)" aria-hidden="true">✓</span>
      <span
        v-if="o.role"
        class="role"
        :class="o.role"
        aria-hidden="true"
      ></span>
      {{ o.label
      }}<span v-if="o.detail" class="visually-hidden">{{ o.detail }}</span>
    </button>
  </fieldset>
</template>

<style scoped>
.chips {
  display: flex;
  margin: 0;
  padding: 0;
  border: 0;
  flex-wrap: wrap;
  gap: 8px;
}
.chip {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 32px;
  padding: 0 12px;
  border: 1px solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  color: var(--muted);
  font-size: var(--fs-body);
}
.chip::after {
  content: "";
  position: absolute;
  inset: calc((32px - var(--hit)) / 2) -3px;
}
.role {
  width: 8px;
  height: 8px;
  border-radius: 2px;
}
.tank {
  background: var(--tank);
}
.healer {
  background: var(--healer);
}
.dps {
  background: var(--dps);
}
/* A phone: three short chips to a row. */
@media (width < 560px) {
  .chips {
    gap: 4px;
  }
  .chip {
    padding: 0 8px;
    font-size: var(--fs-label);
  }
}
.chip[aria-pressed="true"] {
  border-color: var(--accent);
  background: var(--soft);
  color: var(--accent);
}
</style>
