<script setup lang="ts">
// A key point: a colored kicker (what kind of problem), the finding, one muted line, and one action at the bottom.
withDefaults(
  defineProps<{
    kicker: string;
    title: string;
    detail?: string | undefined;
    action?: string | undefined;
    tone?: "bad" | "warn" | "accent";
    dialog?: boolean;
  }>(),
  { tone: "accent", dialog: false },
);
const emit = defineEmits<{ act: [] }>();
defineSlots<{ tip?: () => unknown; default?: () => unknown }>();
</script>

<template>
  <article class="key">
    <p class="kicker" :class="tone">{{ kicker }}<slot name="tip" /></p>
    <h3>{{ title }}</h3>
    <p v-if="detail" class="detail">{{ detail }}</p>
    <slot />
    <p v-if="action" class="act">
      <button
        type="button"
        class="link"
        :aria-haspopup="dialog ? 'dialog' : undefined"
        @click="emit('act')"
      >
        {{ action }} <span aria-hidden="true">→</span>
      </button>
    </p>
  </article>
</template>

<style scoped>
.key {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 14px 16px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
p {
  margin: 0;
}
.kicker {
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 12px;
  font-weight: 600;
}
.bad {
  color: var(--bad);
}
.warn {
  color: var(--warn);
}
.accent {
  color: var(--accent);
}
h3 {
  font: 600 14px / 1.45 var(--font);
}
.detail {
  color: var(--muted);
  font-size: 13px;
}
.act {
  margin-top: auto;
  padding-top: 4px;
  font-size: 13px;
}
</style>
