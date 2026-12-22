<script setup lang="ts">
import { onMounted, ref } from "vue";

// Moving sideways within one level (the pulls of a fight, the members of a pull): ‹, the list, ›.
// The list in the slot keeps the order of the level above, so › always goes where the reader expects.
// band: a full-width white strip right under the page bar (in #band), ‹ at the far left, › at the far right and the
// list sharing the width between them; it renders in place until the page is mounted (and on the server).
defineProps<{
  prevLabel: string;
  nextLabel: string;
  hasPrev: boolean;
  hasNext: boolean;
  band?: boolean;
}>();
const emit = defineEmits<{ prev: []; next: [] }>();
defineSlots<{ default: () => unknown }>();
defineOptions({ inheritAttrs: false });
const mounted = ref(false);
onMounted(() => {
  mounted.value = !!document.getElementById("band");
});
</script>

<template>
  <Teleport to="#band" :disabled="!band || !mounted">
    <div class="switch-list" :class="{ band }" v-bind="$attrs">
      <div class="inner">
        <button
          type="button"
          class="btn icon step"
          :aria-label="prevLabel"
          :disabled="!hasPrev"
          @click="emit('prev')"
        >
          <span aria-hidden="true">‹</span>
        </button>
        <div class="items"><slot /></div>
        <button
          type="button"
          class="btn icon step"
          :aria-label="nextLabel"
          :disabled="!hasNext"
          @click="emit('next')"
        >
          <span aria-hidden="true">›</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.switch-list {
  min-width: 0;
}
.inner {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
/* .btn.icon is 36 wide; the arrows keep the full 44px target. */
.btn.step {
  flex: none;
  width: var(--hit);
  min-height: var(--hit);
  font-size: 20px;
}
/* As wide as its items, so › follows a short list; a long one shrinks and scrolls inside. */
.items {
  flex: 0 1 auto;
  min-width: 0;
}
.band {
  background: var(--panel);
  border-bottom: var(--bw) solid var(--line);
}
/* The band's arrows sit 24px outside the page's content, as the board draws them. */
.band .inner {
  box-sizing: border-box;
  max-width: 1248px;
  margin: 0 auto;
  padding: 10px 24px;
  gap: 12px;
}
.band .items {
  display: flex;
  flex: 1;
  height: 84px;
}
@media (width < 720px) {
  .band .inner {
    padding: 0 8px 8px;
    gap: 8px;
  }
  .band .items {
    height: 70px;
  }
}
</style>
