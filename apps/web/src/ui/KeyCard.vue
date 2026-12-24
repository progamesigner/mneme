<script setup lang="ts">
import EventMark from "./EventMark.vue";
import TimeButton from "./TimeButton.vue";

// A key point: a kicker with the timeline's mark for its kind, the finding, one muted line, and one link below.
// With a time span the whole card is a button that selects that span on the timeline; the link goes elsewhere.
withDefaults(
  defineProps<{
    kicker: string;
    title: string;
    detail?: string | undefined;
    action?: string | undefined;
    tone?: "bad" | "hold" | "accent";
    mark?: InstanceType<typeof EventMark>["$props"]["kind"] | undefined;
    fromMs?: number | undefined;
    toMs?: number | undefined;
    pressed?: boolean;
    dialog?: boolean;
  }>(),
  { tone: "accent", pressed: false, dialog: false },
);
const emit = defineEmits<{ act: []; pick: [] }>();
defineSlots<{ tip?: () => unknown; default?: () => unknown }>();
</script>

<template>
  <article class="card small key" :class="{ on: pressed }">
    <button
      v-if="fromMs !== undefined"
      type="button"
      class="main"
      :aria-pressed="pressed"
      @click="emit('pick')"
    >
      <span class="head across">
        <span class="kicker toned across strong label" :class="tone"
          ><EventMark v-if="mark" :kind="mark" /><span class="kicker-text">{{
            kicker
          }}</span></span
        >
        <TimeButton :from-ms="fromMs" :to-ms="toMs" :pressed="pressed" still />
      </span>
      <span class="title">{{ title }}</span>
      <span v-if="detail" class="detail muted">{{ detail }}</span>
    </button>
    <template v-else>
      <p class="kicker toned across strong label" :class="tone">
        <EventMark v-if="mark" :kind="mark" />{{ kicker }}<slot name="tip" />
      </p>
      <h3 class="title">{{ title }}</h3>
      <p v-if="detail" class="detail muted">{{ detail }}</p>
    </template>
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
}
.main {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin: -4px -4px 0;
  padding: 4px;
  border-radius: var(--r-in);
}
.main:hover {
  background: var(--raise);
}
.head {
  justify-content: space-between;
}
.title {
  font: 600 var(--fs-body) / 1.45 var(--font);
}
.detail {
  font-size: var(--fs-body);
}
.act {
  margin-top: auto;
  font-size: var(--fs-body);
}
/* The full touch height, without its empty half showing as space under the words. */
.act .link {
  min-height: var(--hit);
  margin-block: -12px;
}
/* A phone, as its board: the mark, the title and the time on one row, the detail under the title. */
@media (width < 720px) {
  .main {
    display: grid;
    grid-template-columns: 12px minmax(0, 1fr) auto;
    align-items: center;
    gap: 4px 12px;
  }
  .head {
    display: contents;
  }
  .main .kicker {
    grid-area: 1 / 1;
  }
  .main :deep(.time-chip) {
    grid-area: 1 / 3;
  }
  .main .title {
    grid-area: 1 / 2;
  }
  .main .detail {
    grid-area: 2 / 2;
  }
  .main .kicker-text {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .main ~ .act {
    padding-inline-start: 24px;
  }
}
</style>
