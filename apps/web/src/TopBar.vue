<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from "vue";
import { useI18n } from "vue-i18n";
import BrandMark from "./ui/BrandMark.vue";
import PathBar from "./ui/PathBar.vue";
import ToggleSwitch from "./ui/ToggleSwitch.vue";

// The bar on every page: the brand (home), where you are, then the names switch, the page's own buttons (the
// slot) and the settings. Narrow, it is one row: a way up one level, then the buttons; names move to settings.
const showNames = defineModel<boolean>("showNames", { required: true });
const props = defineProps<{
  crumbs: readonly { label: string; href: string }[];
  // Pages that show players have the names switch.
  names: boolean;
}>();
const emit = defineEmits<{ home: []; go: [index: number]; settings: [] }>();
defineSlots<{ end?: (p: { narrow: boolean }) => unknown }>();
// The same width at which the bar stops sticking to the top.
const query = matchMedia("(width < 720px)");
const narrow = ref(query.matches);
const onWidth = () => {
  narrow.value = query.matches;
};
query.addEventListener("change", onWidth);
onBeforeUnmount(() => query.removeEventListener("change", onWidth));
// One level up from here; on the top level the brand goes home instead.
const up = computed(() =>
  props.crumbs.length > 1 ? props.crumbs.length - 2 : undefined,
);
const goUp = (event: MouseEvent) => {
  if (
    up.value === undefined ||
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  emit("go", up.value);
};
const { t } = useI18n();
const home = (event: MouseEvent) => {
  if (
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  emit("home");
};
</script>

<template>
  <header class="bar" :class="{ narrow }">
    <a
      v-if="narrow && up !== undefined"
      class="up"
      :href="crumbs[up]?.href"
      @click="goUp"
      ><span class="arrow" aria-hidden="true">‹</span
      ><span class="up-text">{{ crumbs[up]?.label }}</span></a
    >
    <a v-else class="home" href="/" :aria-label="t('nav.home')" @click="home"
      ><BrandMark /></a
    >
    <PathBar
      v-if="crumbs.length && !narrow"
      class="path"
      :crumbs="crumbs"
      :label="t('nav.label')"
      @go="emit('go', $event)"
    />
    <div class="end">
      <ToggleSwitch
        v-if="names && !narrow"
        v-model="showNames"
        :label="t('settings.names')"
      />
      <slot name="end" :narrow="narrow" />
      <button
        type="button"
        class="gear"
        :aria-label="t('settings.open')"
        @click="emit('settings')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="12" r="3" />
          <path
            d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"
          />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.bar {
  position: sticky;
  top: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
  min-height: 64px;
  box-sizing: border-box;
  padding: 8px clamp(12px, 3vw, 24px);
  background: var(--panel);
  border-bottom: var(--bw) solid var(--line);
}
/* On narrow or short screens (a phone on its side) the bar would cover too much, so it scrolls away. */
@media (width < 720px), (height < 500px) {
  .bar {
    position: static;
  }
}
.home {
  display: inline-flex;
  align-items: center;
  min-height: var(--hit);
  color: inherit;
  text-decoration: none;
}
.path {
  flex: 1 1 200px;
}
/* Narrow: one row that never wraps; the way up gives way first. */
.narrow {
  flex-wrap: nowrap;
  min-height: 60px;
}
.up {
  display: inline-flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 4px;
  min-width: 0;
  min-height: var(--hit);
  color: var(--accent);
  font-weight: 600;
  text-decoration: none;
}
.arrow {
  font-size: 20px;
}
.up-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.end {
  display: flex;
  flex: none;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
}
/* A share's copy and send buttons need the room on the narrowest phones; the brand keeps its mark. */
@media (width < 360px) {
  .narrow:has(.end .actions) .home :deep(.words) {
    display: none;
  }
}
.gear {
  display: inline-grid;
  place-items: center;
  width: var(--hit);
  height: var(--hit);
  border: var(--bw) solid var(--line);
  border-radius: 10px;
  background: var(--panel);
}
.gear:hover {
  background: var(--raise);
}
.gear svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
}
</style>
