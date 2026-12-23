<script setup lang="ts">
import InfoTip from "./InfoTip.vue";

// A part's heading: the title (with any muted small text or tags after it) on the left, and its explanation's (i)
// at the end of the same line, so every part's (i) lines up with the right edge of the table below.
export type TipPart = string | Readonly<{ title: string; text: string }>;
withDefaults(
  defineProps<{
    id: string;
    level?: "h3" | "h4";
    tipLabel?: string | undefined;
    parts?: readonly TipPart[] | undefined;
  }>(),
  { level: "h3", tipLabel: undefined, parts: undefined },
);
</script>

<template>
  <div class="section-head">
    <component :is="level" :id="id" class="title"><slot /></component>
    <InfoTip v-if="tipLabel && parts?.length" end :label="tipLabel">
      <span v-for="(p, i) in parts" :key="i" class="part">
        <template v-if="typeof p === 'string'">{{ p }}</template>
        <template v-else><strong>{{ p.title }}</strong>{{ p.text }}</template>
      </span>
    </InfoTip>
  </div>
</template>

<style scoped>
.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: var(--hit);
}
/* The (i) ends exactly at the table's right edge; its hit area still reaches past it. */
.section-head :deep(.ib) {
  margin-inline-end: 0;
}
.title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 12px;
  margin: 0;
  font: 600 14px var(--font);
}
.title :slotted(small) {
  color: var(--muted);
  font-weight: 400;
}
.part {
  display: block;
}
.part + .part {
  margin-top: 8px;
}
strong {
  display: block;
}
</style>
