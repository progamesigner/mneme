<script setup lang="ts">
import { ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import { freshness, readable, type SavedMeta } from "./saved";
import ContentCard from "./ui/ContentCard.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";

// Reports kept in this browser: open one without its log, delete one or all. A report from an earlier analysis
// version opens with a warning on every view of it; one from a newer version waits for this page to reload.
const props = defineProps<{
  saved: readonly SavedMeta[];
  status: "loading" | "ready" | "unavailable" | "blocked" | "closed";
  problem: "failed" | undefined;
  // Reading is going on; a saved report waits until the player numbers of the files being read are final.
  busy: boolean;
}>();
const emit = defineEmits<{
  open: [id: string];
  delete: [id: string];
  deleteAll: [];
}>();
const { t } = useI18n();
const { size, when } = useFormat();
const confirm = ref<HTMLDialogElement>();
const askAll = () => confirm.value?.showModal();
const onConfirm = () => {
  if (confirm.value?.returnValue === "delete") emit("deleteAll");
};
// An earlier analysis version's report opens with a warning; a newer one or an unknown shape does not.
const openable = (m: SavedMeta) =>
  freshness(m) === "current" || freshness(m) === "older";
const stateText = (m: SavedMeta) => {
  const fresh = freshness(m);
  return fresh === "current"
    ? t("saved.current")
    : t(`saved.${fresh}`, { v: m.analysis });
};
</script>

<template>
  <section class="saved" aria-labelledby="saved-title">
    <div class="toolbar">
      <h2 id="saved-title">
        {{ t("saved.heading") }}
        <span v-if="props.saved.length" class="count">{{
          props.saved.length
        }}</span>
      </h2>
      <span class="grow"></span>
      <button
        v-if="props.saved.length > 0 && status === 'ready'"
        type="button"
        class="btn"
        @click="askAll"
      >
        {{ t("saved.deleteAll") }}
      </button>
    </div>
    <p v-if="status === 'unavailable'" class="note">
      {{ t("saved.unavailable") }}
    </p>
    <p v-else-if="status === 'blocked'" class="note">
      {{ t("saved.blocked") }}
    </p>
    <p v-else-if="status === 'closed'" class="note">{{ t("saved.closed") }}</p>
    <p v-else-if="status === 'ready' && props.saved.length === 0" class="note">
      {{ t("saved.empty") }}
    </p>
    <p v-if="problem" class="note" role="alert">
      {{ t(`saved.${problem}`) }}
    </p>
    <ContentCard v-if="props.saved.length > 0" flush tag="div">
      <ScrollRegion :label="t('saved.heading')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("files.file") }}</th>
              <th scope="col">{{ t("saved.readAt") }}</th>
              <th scope="col">{{ t("saved.analysis") }}</th>
              <th scope="col">
                <span class="visually-hidden">{{ t("files.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="m in props.saved" :key="m.id">
              <th scope="row">
                <span class="name">{{ m.name }}</span>
                <small v-if="readable(m)"
                  >{{ size(m.size) }}・{{
                    t("file.fights", { n: m.fights }, m.fights)
                  }}</small
                >
              </th>
              <td>
                <template v-if="readable(m)">
                  {{ when(m.readAt) }}
                  <small lang="en">{{ m.app }}</small>
                </template>
              </td>
              <td>
                <span
                  class="tag"
                  :class="freshness(m) === 'current' ? 'good' : 'warn'"
                  >{{
                    stateText(m)
                  }}</span
                >
              </td>
              <td class="num">
                <span class="actions">
                  <button
                    type="button"
                    class="btn small primary"
                    :disabled="busy || !openable(m) || status !== 'ready'"
                    :aria-label="t('saved.openOf', { file: m.name })"
                    @click="emit('open', m.id)"
                  >
                    {{ t("saved.open") }}
                  </button>
                  <button
                    type="button"
                    class="btn small"
                    :disabled="status !== 'ready'"
                    :aria-label="t('saved.deleteOf', { file: m.name })"
                    @click="emit('delete', m.id)"
                  >
                    {{ t("saved.delete") }}
                  </button>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </ContentCard>
    <p class="note">{{ t("saved.note") }}</p>
    <dialog
      ref="confirm"
      class="confirm"
      aria-labelledby="saved-confirm"
      @close="onConfirm"
    >
      <form method="dialog">
        <p id="saved-confirm">
          {{
            t("saved.confirmAll", { n: props.saved.length }, props.saved.length)
          }}
        </p>
        <div class="buttons">
          <button type="submit" value="cancel" class="btn" autofocus>
            {{ t("saved.cancel") }}
          </button>
          <button type="submit" value="delete" class="btn primary">
            {{ t("saved.deleteAll") }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.saved {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.saved > * {
  min-width: 0;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.toolbar h2 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
}
.count {
  color: var(--muted);
  font-weight: 500;
}
.grow {
  flex: 1;
}
th[scope="row"] {
  min-width: 12em;
  white-space: normal;
}
.name {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.note {
  margin: 0;
}
.actions {
  display: inline-flex;
  gap: 6px;
}
.confirm {
  max-width: min(420px, calc(100vw - 32px));
  padding: 20px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--bg);
  color: var(--text);
}
.confirm::backdrop {
  background: var(--overlay);
}
.confirm p {
  margin: 0 0 16px;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
</style>
