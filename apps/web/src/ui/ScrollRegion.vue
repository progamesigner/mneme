<script setup lang="ts">
// Cards opt in to labels supplied by each table, including conditional and repeated columns.
defineProps<{ label: string; cards?: boolean }>();
</script>

<template>
  <div class="region" :class="{ cards }">
    <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: Safari does not focus scrollers -->
    <section class="scroll shrinks" tabindex="0" :aria-label="label">
      <slot />
    </section>
  </div>
</template>

<style scoped>
.region {
  min-inline-size: 0;
}
.cards {
  container: data-table / inline-size;
}
/* relative: hidden labels inside are positioned here, not past the page edge. */
.scroll {
  position: relative;
  overflow-x: auto;
}
.cards :deep(tbody th[scope="row"]) {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: var(--panel);
}
@container data-table (width < 440px) {
  .cards .scroll {
    overflow: visible;
  }
  .cards :deep(table.data),
  .cards :deep(tbody) {
    display: block;
    inline-size: 100%;
    min-inline-size: 0;
  }
  .cards :deep(thead) {
    display: none;
  }
  .cards :deep(tbody tr) {
    display: block;
    margin: 12px;
    border: 1px solid var(--hair);
    border-radius: var(--r);
  }
  .cards :deep(table.data tbody tr > *) {
    display: block;
    min-inline-size: 0;
    white-space: normal;
    overflow-wrap: anywhere;
    text-align: start;
  }
  .cards :deep(tbody th[scope="row"]) {
    inset-block-start: 0;
    background: var(--raise);
    border-radius: var(--r) var(--r) 0 0;
  }
  .cards :deep(td[data-label]::before) {
    content: attr(data-label);
    display: block;
    margin-block-end: 4px;
    color: var(--muted);
    font-size: var(--fs-label);
    font-weight: 500;
  }
  .cards :deep(table.data tbody tr > :last-child) {
    border-block-end: 0;
  }
  .cards :deep(.ib) {
    font-size: var(--fs-label);
  }
  .cards :deep(button) {
    max-inline-size: 100%;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
@media (pointer: coarse) {
  .cards :deep(button),
  .cards :deep(select) {
    min-inline-size: 44px;
    min-block-size: 44px;
  }
}
</style>
