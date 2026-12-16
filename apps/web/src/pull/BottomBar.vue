<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import type { FileWindow } from "../report";
import type { FightTrend } from "../trends";
import SideSheet from "../ui/SideSheet.vue";

// Phones: the main moves at the bottom edge, within thumb reach. Back, the pulls before and after,
// a member list and a list of the page's sections; both lists open as bottom sheets.
const props = defineProps<{
  window: FileWindow;
  fight: FightTrend<FileWindow> | undefined;
  person: number | undefined;
  label: (player: number) => string;
}>();
const emit = defineEmits<{
  back: [];
  select: [key: string];
  person: [player: number];
}>();
const { t } = useI18n();
const index = computed(
  () =>
    props.fight?.pulls.findIndex((p) => p.window.key === props.window.key) ??
    -1,
);
const prev = computed(() => props.fight?.pulls[index.value - 1]);
const next = computed(() => props.fight?.pulls[index.value + 1]);

const sheet = ref<"members" | "sections">();
type Section = { el: HTMLElement; text: string };
const sections = ref<Section[]>([]);
const openSections = () => {
  // Cards with a heading, plus labelled sections without one (the members, raidwides and events card).
  sections.value = [
    ...document.querySelectorAll<HTMLElement>(
      ".pull .main :is(h2, section[aria-label])",
    ),
  ]
    .filter((el) => el.offsetParent !== null)
    .map((el) => ({
      el,
      text: (el.getAttribute("aria-label") ?? el.textContent ?? "").trim(),
    }));
  sheet.value = "sections";
};
const go = (s: Section) => {
  sheet.value = undefined;
  const card =
    s.el.closest<HTMLElement>("section, article, [role=region]") ?? s.el;
  card.scrollIntoView({ block: "start" });
  if (!s.el.hasAttribute("tabindex")) s.el.tabIndex = -1;
  // A frame later, after the dialog has handed focus back to its opener.
  requestAnimationFrame(() => s.el.focus({ preventScroll: true }));
};
const choose = (player: number) => {
  sheet.value = undefined;
  emit("person", player);
};
</script>

<template>
  <nav class="bottom" :aria-label="t('bottom.label')">
    <button
      v-if="person !== undefined"
      type="button"
      class="item"
      @click="emit('back')"
    >
      <span aria-hidden="true">←</span>{{ t("bottom.team") }}
    </button>
    <button v-else type="button" class="item" @click="emit('back')">
      <span aria-hidden="true">←</span>{{ t("bottom.pulls") }}
    </button>
    <button
      type="button"
      class="item"
      :aria-disabled="!prev"
      :aria-label="
        prev ? t('session.pull', { n: prev.number }) : t('pull.first')
      "
      @click="prev && emit('select', prev.window.key)"
    >
      <span aria-hidden="true">‹</span>{{ t("bottom.prev") }}
    </button>
    <button
      type="button"
      class="item"
      :aria-disabled="!next"
      :aria-label="
        next ? t('session.pull', { n: next.number }) : t('pull.last')
      "
      @click="next && emit('select', next.window.key)"
    >
      {{ t("bottom.next") }}<span aria-hidden="true">›</span>
    </button>
    <button
      type="button"
      class="item"
      aria-haspopup="dialog"
      @click="sheet = 'members'"
    >
      {{ t("bottom.members") }}
    </button>
    <button
      type="button"
      class="item"
      aria-haspopup="dialog"
      @click="openSections"
    >
      {{ t("bottom.sections") }}
    </button>
  </nav>
  <SideSheet
    :open="sheet === 'members'"
    edge="bottom"
    labelledby="bottom-members"
    @close="sheet = undefined"
  >
    <h2 id="bottom-members">{{ t("bottom.members") }}</h2>
    <ul class="list">
      <li v-for="r in window.rows" :key="r.player">
        <button
          type="button"
          class="row"
          :aria-current="r.player === person ? 'true' : undefined"
          @click="choose(r.player)"
        >
          <span>{{ label(r.player) }}</span>
          <span class="muted">{{ r.abbreviation }}</span>
        </button>
      </li>
    </ul>
  </SideSheet>
  <SideSheet
    :open="sheet === 'sections'"
    edge="bottom"
    labelledby="bottom-sections"
    @close="sheet = undefined"
  >
    <h2 id="bottom-sections">{{ t("bottom.sections") }}</h2>
    <ul class="list">
      <li v-for="(s, i) in sections" :key="i">
        <button type="button" class="row" @click="go(s)">{{ s.text }}</button>
      </li>
    </ul>
  </SideSheet>
</template>

<style scoped>
.bottom {
  display: none;
}
@media (width < 760px) {
  .bottom {
    display: grid;
  }
}
.bottom {
  position: fixed;
  inset-inline: 0;
  inset-block-end: 0;
  z-index: 20;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  padding-block-end: env(safe-area-inset-bottom, 0px);
  padding-inline: env(safe-area-inset-left, 0px) env(safe-area-inset-right, 0px);
  border-block-start: var(--bw) solid var(--line);
  background: var(--panel);
}
.item {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  min-block-size: 56px;
  padding: 0 4px;
  color: var(--text);
  font-size: 13px;
  text-align: center;
}
/* aria-disabled, not disabled: the end button stays focused after the last tap instead of dropping focus. */
.item[aria-disabled="true"] {
  color: var(--muted);
}
.list {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  inline-size: 100%;
  min-block-size: 48px;
  padding: 0 4px;
  border-block-end: 1px solid var(--line);
}
.row[aria-current="true"] {
  font-weight: 700;
}
</style>
