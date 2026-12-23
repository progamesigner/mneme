<script setup lang="ts">
import { nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { MyShare } from "./my-shares";
import { type SharingProblem, shareLink } from "./share-flow";
import ConfirmDialog from "./ui/ConfirmDialog.vue";
import CopyButton from "./ui/CopyButton.vue";
import IconButton from "./ui/IconButton.vue";
import ShareMeter from "./ui/ShareMeter.vue";

// The shares made in this browser: copy a link again, delete one (on the server, then here), or delete them all;
// each delete asks first. An expired share is already gone from the server, so it is only removed from the list.
const props = defineProps<{
  shares: readonly MyShare[];
  status: "loading" | "ready" | "unavailable";
  expired: (share: MyShare) => boolean;
  remove: (id: string) => Promise<SharingProblem | undefined>;
}>();
const { t } = useI18n();
const { date, clock, monthDay } = useFormat();
const busy = ref(false);
// Why the last delete did not happen, by share id, or for delete all.
const problems = ref<Record<string, SharingProblem>>({});
const link = (s: MyShare) => shareLink(location.origin, s.id, s.key);
// Button names: one pull can be shared several times a day, so each also names when its share was made.
const named = (key: string, s: MyShare) =>
  t(key, { label: s.label, date: date(s.createdAt), time: clock(s.createdAt) });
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
  const problem = await props.remove(s.id);
  const { [s.id]: _, ...rest } = problems.value;
  problems.value = problem ? { ...rest, [s.id]: problem } : rest;
  busy.value = false;
  await keepFocus(index);
}
const askOne = (s: MyShare) => {
  if (props.expired(s)) return void removeOne(s);
  asked.value = s;
  confirmOne.value?.ask();
};
</script>

<template>
  <section ref="section" class="shares" aria-labelledby="shares-title">
    <h2 id="shares-title" class="visually-hidden" tabindex="-1">
      {{ t("myShares.heading") }}
    </h2>
    <p v-if="status === 'unavailable'" class="note">
      {{ t("myShares.unavailable") }}
    </p>
    <div v-else-if="status === 'ready' && shares.length === 0" class="empty">
      <h2>{{ t("myShares.emptyTitle") }}</h2>
      <p>{{ t("myShares.empty") }}</p>
    </div>
    <ul v-if="shares.length > 0" class="rows">
      <li v-for="s in shares" :key="s.id" :class="{ gone: expired(s) }">
        <span class="date" :title="date(s.createdAt)" aria-hidden="true">
          <small>{{ monthDay(s.createdAt).month }}</small>
          <b>{{ monthDay(s.createdAt).day }}</b>
        </span>
        <div class="what">
          <span class="visually-hidden">{{
            t("myShares.made", { date: date(s.createdAt) })
          }}</span>
          <strong class="title" :title="s.label">{{ s.label }}</strong>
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
          <small v-if="problems[s.id]" class="problem" role="alert">{{
            t(`shareError.${problems[s.id]}`)
          }}</small>
        </div>
        <span class="meta">
          <span
            class="meta-icon"
            :title="
              s.scope === 'window' ? t('myShares.pull') : t('myShares.file')
            "
          >
            <svg
              v-if="s.scope === 'file'"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <rect x="8" y="2" width="12" height="16" rx="2" />
              <path d="M4 6v14a2 2 0 0 0 2 2h10" />
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path
                d="M14 2H7a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V7z"
              />
              <path d="M14 2v5h5" />
            </svg>
            <span class="visually-hidden">{{
              s.scope === "window" ? t("myShares.pull") : t("myShares.file")
            }}</span>
          </span>
          <span
            class="meta-icon"
            :class="{ named: s.names }"
            :title="s.names ? t('myShares.names') : t('myShares.numbers')"
          >
            <svg v-if="s.names" viewBox="0 0 24 24" aria-hidden="true">
              <circle cx="12" cy="8" r="4" />
              <path d="M4 20a8 8 0 0 1 16 0" />
            </svg>
            <svg v-else viewBox="0 0 24 24" aria-hidden="true">
              <path d="M5 9h14M5 15h14M10 4 8 20M16 4l-2 16" />
            </svg>
            <span class="visually-hidden">{{
              s.names ? t("myShares.names") : t("myShares.numbers")
            }}</span>
          </span>
        </span>
        <span class="actions">
          <CopyButton
            v-if="!expired(s)"
            :text="link(s)"
            :label="named('myShares.copyOf', s)"
          />
          <IconButton
            tone="delete"
            :disabled="busy || status !== 'ready'"
            :label="
              named(expired(s) ? 'myShares.removeOf' : 'myShares.deleteOf', s)
            "
            @click="askOne(s)"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
            </svg>
          </IconButton>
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
  </section>
</template>

<style scoped>
.shares {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.note {
  margin: 0;
}
.empty {
  display: flex;
  flex-direction: column;
  justify-content: center;
  min-height: 140px;
  padding: 28px 24px;
  border: var(--bw) solid var(--line);
  border-radius: 12px;
  background: var(--panel);
  text-align: center;
}
.empty h2 {
  margin: 0 0 4px;
  font-size: 16px;
}
.empty p {
  margin: 0;
  color: var(--muted);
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
  box-sizing: border-box;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) auto auto;
  align-items: center;
  column-gap: 14px;
  min-height: 76px;
  padding: 12px 12px 12px 16px;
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
    grid-template-columns: 44px minmax(0, 1fr) auto;
    row-gap: 6px;
    min-height: 72px;
  }
  .date b {
    font-size: 21px;
  }
  .title {
    font-size: 15px;
  }
  .meta {
    grid-column: 2;
    grid-row: 2;
    justify-self: start;
  }
}
.date {
  display: grid;
  text-align: center;
}
.date small {
  color: var(--muted);
  font-size: 12px;
}
.date b {
  font-size: 22px;
  line-height: 1.1;
}
.what {
  display: grid;
  gap: 6px;
  min-width: 0;
}
.title {
  font-size: 16px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.what small {
  color: var(--muted);
  font-size: 13px;
}
.left {
  max-width: 220px;
  color: var(--muted);
  font-size: 13px;
  white-space: nowrap;
}
.meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.meta-icon {
  display: inline-grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 1px solid var(--line);
  border-radius: 8px;
  background: var(--raise);
  color: var(--muted);
}
.meta-icon.named {
  border-color: color-mix(in srgb, var(--accent) 40%, var(--panel));
  color: var(--accent);
}
.meta-icon svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.problem {
  color: var(--bad);
}
/* The actions sit apart from the share's facts, as on the home rows. */
.actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding-inline-start: 8px;
  border-inline-start: 1px solid var(--hair);
}
</style>
