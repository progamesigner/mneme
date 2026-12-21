<script setup lang="ts">
import { nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { MyShare } from "./my-shares";
import { type SharingProblem, shareLink } from "./share-flow";
import ConfirmDialog from "./ui/ConfirmDialog.vue";
import CopyButton from "./ui/CopyButton.vue";
import ShareMeter from "./ui/ShareMeter.vue";

// The shares made in this browser: copy a link again, delete one (on the server, then here), or delete them all;
// each delete asks first. An expired share is already gone from the server, so it is only removed from the list.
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
const confirm = ref<InstanceType<typeof ConfirmDialog>>();
const confirmOne = ref<InstanceType<typeof ConfirmDialog>>();
const asked = ref<MyShare>();
const section = ref<HTMLElement>();
const DAY = 86_400_000;
const daysLeft = (s: MyShare) =>
  Math.max(0, Math.ceil((s.expiresAt - Date.now()) / DAY));

// A delete disables its button and may remove its row, which drops keyboard focus to the page.
async function keepFocus(index: number) {
  await nextTick();
  const el = section.value;
  if (!el || el.contains(document.activeElement)) return;
  const rows = el.querySelectorAll("li");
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
const askAll = () => confirm.value?.ask();
const askOne = (s: MyShare) => {
  if (props.expired(s)) return void removeOne(s);
  asked.value = s;
  confirmOne.value?.ask();
};
async function onConfirm() {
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
      <h2 id="shares-title" class="visually-hidden" tabindex="-1">
        {{ t("myShares.heading") }}
      </h2>
      <p class="note">{{ t("myShares.note") }}</p>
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
    <ul v-if="shares.length > 0" class="rows">
      <li v-for="s in shares" :key="s.id" :class="{ gone: expired(s) }">
        <div class="what">
          <strong>{{ s.label }}</strong>
          <small
            >{{ t("myShares.made", { date: date(s.createdAt) }) }}・{{
              s.scope === "window" ? t("myShares.pull") : t("myShares.file")
            }}・{{
              s.names ? t("myShares.names") : t("myShares.numbers")
            }}</small
          >
          <small v-if="problems[s.id]" class="problem" role="alert">{{
            t(`shareError.${problems[s.id]}`)
          }}</small>
        </div>
        <ShareMeter
          class="left"
          :value="expired(s) ? 0 : daysLeft(s) / s.retention"
          :tone="expired(s) ? 'muted' : daysLeft(s) <= 3 ? 'hold' : 'accent'"
        >
          {{
            expired(s)
              ? t("myShares.expired")
              : t("myShares.daysLeft", { n: daysLeft(s) }, daysLeft(s))
          }}
        </ShareMeter>
        <span class="actions">
          <CopyButton
            v-if="!expired(s)"
            :text="link(s)"
            :label="named('myShares.copyOf', s)"
          />
          <button
            type="button"
            class="icon delete"
            :disabled="busy || status !== 'ready'"
            :aria-label="
              named(expired(s) ? 'myShares.removeOf' : 'myShares.deleteOf', s)
            "
            @click="askOne(s)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>
          </button>
        </span>
      </li>
    </ul>
    <ConfirmDialog
      ref="confirmOne"
      :body="t('myShares.confirmOne', { label: asked?.label ?? '' })"
      :confirm="t('myShares.delete')"
      :cancel="t('myShares.cancel')"
      @confirm="asked && removeOne(asked)"
    />
    <ConfirmDialog
      ref="confirm"
      :body="t('myShares.confirmAll', { n: shares.length }, shares.length)"
      :confirm="t('myShares.deleteAll')"
      :cancel="t('myShares.cancel')"
      @confirm="onConfirm"
    />
  </section>
</template>

<style scoped>
.shares {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 16px;
}
.note {
  margin: 0;
}
.toolbar .note {
  flex: 1 1 320px;
}
.rows {
  container-type: inline-size;
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: 12px;
  overflow: hidden;
}
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 200px auto;
  align-items: center;
  column-gap: 14px;
  min-height: 72px;
  padding: 10px 12px 10px 16px;
  border-bottom: 1px solid var(--hair);
}
li:last-child {
  border-bottom: 0;
}
li.gone {
  color: var(--muted);
}
@container (max-width: 560px) {
  li {
    grid-template-columns: minmax(0, 1fr) auto;
    row-gap: 6px;
  }
  .left {
    grid-row: 2;
  }
}
.what {
  display: grid;
  gap: 4px;
  min-width: 0;
}
.what strong {
  font-size: 16px;
  font-weight: 600;
  overflow-wrap: anywhere;
}
.what small {
  color: var(--muted);
  font-size: 13px;
}
.left {
  font-size: 13px;
  white-space: nowrap;
}
.problem {
  color: var(--bad);
}
.actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.icon {
  display: inline-grid;
  place-items: center;
  width: var(--hit);
  height: var(--hit);
  border-radius: 10px;
  color: var(--muted);
}
.icon:hover:not(:disabled) {
  background: var(--raise);
  color: var(--text);
}
.icon svg {
  width: 20px;
  height: 20px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
</style>
