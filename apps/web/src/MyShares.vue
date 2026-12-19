<script setup lang="ts">
import { nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { MyShare } from "./my-shares";
import { type SharingProblem, shareLink } from "./share-flow";
import ContentCard from "./ui/ContentCard.vue";
import CopyButton from "./ui/CopyButton.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";

// The shares made in this browser: copy a link again, delete one (on the server, then here), or delete them all.
// An expired share is already gone from the server, so it is only removed from the list.
const props = defineProps<{
  shares: readonly MyShare[];
  status: "loading" | "ready" | "unavailable";
  expired: (share: MyShare) => boolean;
  remove: (id: string) => Promise<SharingProblem | undefined>;
  clear: () => Promise<{ failed: number; problem: SharingProblem | undefined }>;
}>();
const { t } = useI18n();
const { date, clock } = useFormat();
const busy = ref(false);
// Why the last delete did not happen, by share id, or for delete all.
const problems = ref<Record<string, SharingProblem>>({});
const allProblem = ref<{
  failed: number;
  problem: SharingProblem | undefined;
}>();
const link = (s: MyShare) => shareLink(location.origin, s.id, s.key);
// Button names: one pull can be shared several times a day, so each also names when its share was made.
const named = (key: string, s: MyShare) =>
  t(key, { label: s.label, date: date(s.createdAt), time: clock(s.createdAt) });
const confirm = ref<HTMLDialogElement>();
const section = ref<HTMLElement>();

// A delete disables its button and may remove its row, which drops keyboard focus to the page.
async function keepFocus(index: number) {
  await nextTick();
  const el = section.value;
  if (!el || el.contains(document.activeElement)) return;
  const rows = el.querySelectorAll("tbody tr");
  const row = rows[Math.min(index, rows.length - 1)];
  (
    row?.querySelector<HTMLElement>("button.delete") ??
    el.querySelector<HTMLElement>("h2")
  )?.focus();
}

async function removeOne(s: MyShare) {
  const index = props.shares.indexOf(s);
  busy.value = true;
  allProblem.value = undefined;
  const problem = await props.remove(s.id);
  const { [s.id]: _, ...rest } = problems.value;
  problems.value = problem ? { ...rest, [s.id]: problem } : rest;
  busy.value = false;
  await keepFocus(index);
}
const askAll = () => {
  if (confirm.value) confirm.value.returnValue = "";
  confirm.value?.showModal();
};
async function onConfirm() {
  if (confirm.value?.returnValue !== "delete") return;
  busy.value = true;
  problems.value = {};
  const result = await props.clear();
  allProblem.value = result.failed > 0 ? result : undefined;
  busy.value = false;
  await keepFocus(0);
}
</script>

<template>
  <section ref="section" class="shares" aria-labelledby="shares-title">
    <div class="toolbar">
      <h2 id="shares-title" tabindex="-1">
        {{ t("myShares.heading") }}
        <span v-if="shares.length" class="count">{{ shares.length }}</span>
      </h2>
      <span class="grow"></span>
      <button
        v-if="shares.length > 0 && status === 'ready'"
        type="button"
        class="btn"
        :disabled="busy"
        @click="askAll"
      >
        {{ t("myShares.deleteAll") }}
      </button>
    </div>
    <p v-if="status === 'unavailable'" class="note">
      {{ t("myShares.unavailable") }}
    </p>
    <p v-else-if="status === 'ready' && shares.length === 0" class="note">
      {{ t("myShares.empty") }}
    </p>
    <p v-if="allProblem" class="note" role="alert">
      {{
        t(
          "myShares.failedAll",
          {
            n: allProblem.failed,
            reason: t(`shareError.${allProblem.problem ?? "failed"}`),
          },
          allProblem.failed,
        )
      }}
    </p>
    <ContentCard v-if="shares.length > 0" flush tag="div">
      <ScrollRegion :label="t('myShares.heading')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("myShares.what") }}</th>
              <th scope="col">{{ t("myShares.created") }}</th>
              <th scope="col">{{ t("myShares.expires") }}</th>
              <th scope="col">
                <span class="visually-hidden">{{ t("files.actions") }}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="s in shares" :key="s.id">
              <th scope="row">
                <span class="name">{{ s.label }}</span>
                <small
                  >{{
                    s.scope === "window"
                      ? t("myShares.pull")
                      : t("myShares.file")
                  }}・{{
                    s.names ? t("myShares.names") : t("myShares.numbers")
                  }}</small
                >
                <small v-if="problems[s.id]" class="problem" role="alert">{{
                  t(`shareError.${problems[s.id]}`)
                }}</small>
              </th>
              <td>{{ date(s.createdAt) }}</td>
              <td>
                <span v-if="expired(s)" class="tag warn">{{
                  t("myShares.expired")
                }}</span>
                <template v-else>{{ date(s.expiresAt) }}</template>
              </td>
              <td class="num">
                <span class="actions">
                  <CopyButton
                    v-if="!expired(s)"
                    :text="link(s)"
                    :label="named('myShares.copyOf', s)"
                  />
                  <button
                    type="button"
                    class="btn small delete"
                    :disabled="busy || status !== 'ready'"
                    :aria-label="
                      named(
                        expired(s) ? 'myShares.removeOf' : 'myShares.deleteOf',
                        s,
                      )
                    "
                    @click="removeOne(s)"
                  >
                    {{
                      expired(s) ? t("myShares.remove") : t("myShares.delete")
                    }}
                  </button>
                </span>
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
    </ContentCard>
    <p class="note">{{ t("myShares.note") }}</p>
    <dialog
      ref="confirm"
      class="confirm"
      aria-labelledby="shares-confirm"
      @close="onConfirm"
    >
      <form method="dialog">
        <p id="shares-confirm">
          {{ t("myShares.confirmAll", { n: shares.length }, shares.length) }}
        </p>
        <div class="buttons">
          <button type="submit" value="cancel" class="btn" autofocus>
            {{ t("myShares.cancel") }}
          </button>
          <button type="submit" value="delete" class="btn primary">
            {{ t("myShares.deleteAll") }}
          </button>
        </div>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.shares {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.shares > * {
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
th[scope="row"] small {
  display: block;
}
.name {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.problem {
  color: var(--bad);
}
.note {
  margin: 0;
}
.actions {
  display: inline-flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  align-items: center;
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
.confirm:modal {
  overscroll-behavior: contain;
}
.confirm::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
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
