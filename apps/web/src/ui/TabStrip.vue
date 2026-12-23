<script setup lang="ts">
import { nextTick } from "vue";

// A tab strip with a roving tabindex (arrow keys, Home, End); tools sit at its end on the same row.
// The parent renders each panel with id `${idPrefix}-panel-${key}` and role="tabpanel".
const props = defineProps<{
  // A badge is a count or a short score (3/4) that needs a look; 0 or empty shows none.
  tabs: readonly {
    key: string;
    label: string;
    badge?: number | string | undefined;
  }[];
  label: string;
  idPrefix: string;
  // Flush with the content (no inset), each tab followed by a plain count, 0 included: the home page's lists.
  counts?: boolean;
}>();
const model = defineModel<string>({ required: true });
defineSlots<{ tools?: () => unknown }>();
const move = async (event: KeyboardEvent) => {
  const keys = props.tabs.map((t) => t.key);
  const at = keys.indexOf(model.value);
  const next =
    event.key === "ArrowRight"
      ? keys[(at + 1) % keys.length]
      : event.key === "ArrowLeft"
        ? keys[(at - 1 + keys.length) % keys.length]
        : event.key === "Home"
          ? keys[0]
          : event.key === "End"
            ? keys.at(-1)
            : undefined;
  if (next === undefined) return;
  event.preventDefault();
  model.value = next;
  await nextTick();
  document.getElementById(`${props.idPrefix}-tab-${next}`)?.focus();
};
</script>

<template>
  <div class="strip" :class="{ counts }">
    <div class="tabs" role="tablist" :aria-label="label">
      <button
        v-for="t in tabs"
        :id="`${idPrefix}-tab-${t.key}`"
        :key="t.key"
        type="button"
        role="tab"
        :aria-selected="model === t.key"
        :aria-controls="`${idPrefix}-panel-${t.key}`"
        :tabindex="model === t.key ? 0 : -1"
        @click="model = t.key"
        @keydown="move"
      >
        {{ t.label }}
        <span v-if="counts" class="count">{{ t.badge ?? 0 }}</span>
        <span v-else-if="t.badge" class="badge">{{ t.badge }}</span>
      </button>
    </div>
    <div class="tools"><slot name="tools" /></div>
  </div>
</template>

<style scoped>
.strip {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  padding: 8px 12px 0;
  border-bottom: 1px solid var(--line);
}
/* Labels never break mid-word; on a narrow phone the tabs scroll sideways instead. */
.tabs {
  display: flex;
  gap: 4px;
  align-self: flex-end;
  max-width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
}
[role="tab"] {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: var(--hit);
  padding: 0 14px;
  border-bottom: 3px solid transparent;
  flex: none;
  color: var(--muted);
  font-size: var(--fs-tab);
  white-space: nowrap;
}
@media (width < 400px) {
  [role="tab"] {
    padding: 0 8px;
  }
}
[role="tab"]:hover {
  color: var(--text);
}
[role="tab"][aria-selected="true"] {
  border-bottom-color: var(--accent);
  color: var(--text);
  font-weight: 600;
}
.badge {
  padding: 0 6px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--hold) 14%, var(--panel));
  color: var(--hold);
  font-size: var(--fs-label);
  font-weight: 600;
}
.counts {
  gap: 4px 24px;
  padding: 0;
}
.counts .tabs {
  gap: 24px;
}
.counts [role="tab"] {
  min-height: 48px;
  padding: 10px 2px;
  font-size: 15px;
}
.count {
  color: var(--muted);
  font-weight: 500;
}
.tools {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
  margin-inline-start: auto;
  padding-bottom: 4px;
}
/* A note about what the panel shows starts right after the tabs; the other tools stay at the end. */
.tools:has(> .tool-lead) {
  flex: 1 1 auto;
}
.tools > :slotted(.tool-lead) {
  margin-inline-end: auto;
}
.tools:empty {
  display: none;
}
</style>
