<script setup lang="ts">
// Where the page is, after the brand: "› date › fight › pull", each earlier level an underlined link, the last
// one the page itself. When narrow, the levels between the first and the last two fold into "…".
const props = defineProps<{
  crumbs: readonly { label: string; href: string; badge?: string }[];
  label: string;
}>();
const emit = defineEmits<{ go: [index: number] }>();
// A plain click stays in the page; a modified one (new tab, new window) is left to the browser.
const click = (event: MouseEvent, index: number) => {
  if (
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  emit("go", index);
};
const middle = (i: number) => i > 0 && i < props.crumbs.length - 2;
</script>

<template>
  <nav class="path" :aria-label="label">
    <ol :class="{ deep: crumbs.length > 1 }">
      <li v-for="(c, i) in crumbs" :key="i" :class="{ middle: middle(i) }">
        <span v-if="i === crumbs.length - 1" aria-current="page" class="here">{{
          c.label
        }}</span>
        <a v-else :href="c.href" @click="click($event, i)">{{ c.label }}</a>
        <span v-if="c.badge" class="badge">{{ c.badge }}</span>
      </li>
    </ol>
  </nav>
</template>

<style scoped>
.path {
  container-type: inline-size;
  min-width: 0;
}
ol {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0;
  padding: 0;
  font-size: 15px;
  list-style: none;
  white-space: nowrap;
}
li {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
li::before {
  content: "›";
  color: var(--muted);
}
a,
.here {
  display: inline-flex;
  align-items: center;
  min-height: var(--hit);
  overflow: hidden;
  text-overflow: ellipsis;
}
a {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
a:hover {
  text-decoration-thickness: 2px;
}
.here {
  color: var(--text);
  font-weight: 600;
}
.deep .here {
  font-weight: 700;
}
.badge {
  padding: 1px 8px;
  border: var(--bw) solid var(--line);
  border-radius: 999px;
  background: var(--raise);
  color: var(--muted);
  font-size: 13px;
}
@container (max-width: 420px) {
  li.middle {
    display: none;
  }
  li.middle + li:not(.middle)::before {
    content: "› … ›";
  }
}
</style>
