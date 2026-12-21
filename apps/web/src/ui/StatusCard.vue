<script setup lang="ts">
// A page's state in place of its content: what happened, what still works, and what to press next.
// bad when something failed, hold when it needs the reader, info otherwise. Actions go in the slot.
withDefaults(
  defineProps<{
    title: string;
    body?: string | undefined;
    tone?: "info" | "hold" | "bad";
  }>(),
  { tone: "info" },
);
const slots = defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <section class="status" :class="tone">
    <h2>{{ title }}</h2>
    <p v-if="body">{{ body }}</p>
    <div v-if="slots.default" class="actions"><slot /></div>
  </section>
</template>

<style scoped>
.status {
  display: grid;
  gap: 8px;
  padding: 20px;
  border: var(--bw) solid var(--line);
  border-inline-start: 4px solid var(--tone);
  border-radius: var(--r);
  background: var(--panel);
}
.info {
  --tone: var(--accent);
}
.hold {
  --tone: var(--hold);
}
.bad {
  --tone: var(--bad);
}
h2 {
  font-size: 18px;
}
p {
  margin: 0;
  color: var(--muted);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
