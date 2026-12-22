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
  <section class="status" :class="tone">
    <h2>
      <span class="mark" aria-hidden="true">{{
        tone === "info" ? "i" : tone === "quiet" ? "" : "!"
      }}</span>{{ title }}
    </h2>
    <p v-if="body">{{ body }}</p>
    <div v-if="slots.default" class="actions"><slot /></div>
  </section>
</template>

<style scoped>
/* As the board: a round mark in the tone beside the title, the text, then the buttons. */
.status {
  display: grid;
  gap: 10px;
  padding: 18px 20px;
  border: var(--bw) solid var(--line);
  border-radius: 12px;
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
.quiet {
  --tone: var(--muted);
}
h2 {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 16px;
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
  font-size: 15px;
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
  margin: 0;
  color: var(--muted);
  font-size: 14px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 4px;
}
</style>
