<script setup lang="ts">
import { useI18n } from "vue-i18n";
import BrandMark from "./ui/BrandMark.vue";
import PathBar from "./ui/PathBar.vue";
import ToggleSwitch from "./ui/ToggleSwitch.vue";

// The bar on every page: the brand (home), where you are, then the names switch, the page's own buttons (the
// slot) and the settings.
const showNames = defineModel<boolean>("showNames", { required: true });
defineProps<{
  crumbs: readonly { label: string; href: string }[];
  // Pages that show players have the names switch.
  names: boolean;
}>();
const emit = defineEmits<{ home: []; go: [index: number]; settings: [] }>();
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
  <header class="bar">
    <a class="home" href="/" :aria-label="t('nav.home')" @click="home"
      ><BrandMark /></a
    >
    <PathBar
      v-if="crumbs.length"
      class="path"
      :crumbs="crumbs"
      :label="t('nav.label')"
      @go="emit('go', $event)"
    />
    <div class="end">
      <ToggleSwitch
        v-if="names"
        v-model="showNames"
        :label="t('settings.names')"
      />
      <slot name="end" />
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
.end {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-inline-start: auto;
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
