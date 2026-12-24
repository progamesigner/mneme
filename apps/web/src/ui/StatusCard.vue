<script setup lang="ts">
// A page's state in place of its content: what happened, what still works, and what to press next.
// bad when something failed, hold when it needs the reader, info to tell, quiet when nothing is wrong (empty,
// offline). Actions go in the slot.
withDefaults(
  defineProps<{
    title: string;
    body?: string | undefined;
    tone?: "info" | "hold" | "bad" | "quiet";
  }>(),
  { tone: "info" },
);
const slots = defineSlots<{ default?: () => unknown }>();
</script>

<template>
  <section
    class="card status"
    :class="[
      tone,
      tone === 'info' ? 'accent' : tone === 'quiet' ? 'muted' : tone,
    ]"
  >
    <h2>
      <span class="mark section" aria-hidden="true">{{
        tone === "info" ? "i" : tone === "quiet" ? "" : "!"
      }}</span>{{ title }}
    </h2>
    <p v-if="body">{{ body }}</p>
    <div v-if="slots.default" class="actions"><slot /></div>
  </section>
</template>

<style scoped>
/* As the board: a round mark in the tone beside the title, the text, then the buttons. */
h2 {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: var(--fs-section);
}
.mark {
  display: grid;
  flex: none;
  place-items: center;
  box-sizing: border-box;
  width: 30px;
  height: 30px;
  border-radius: 50%;
  background: color-mix(in srgb, var(--tone) 14%, var(--panel));
  color: var(--tone);
  font-weight: 700;
}
.quiet .mark {
  width: 22px;
  height: 22px;
  margin-inline: 4px;
  border: 1.5px solid var(--muted);
  background: none;
}
p {
  color: var(--muted);
  font-size: var(--fs-body);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
