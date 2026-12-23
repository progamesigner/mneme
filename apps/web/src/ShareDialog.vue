<script setup lang="ts">
import {
  DEFAULT_RETENTION_DAYS,
  RETENTION_DAYS,
  type RetentionDays,
} from "@review/api/protocol";
import { computed, nextTick, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { MyShare } from "./my-shares";
import type { SharingProblem } from "./share-flow";
import type { PreviewMember } from "./share-preview";
import { shareSize } from "./share-size";
import InfoTip from "./ui/InfoTip.vue";
import JobIcon from "./ui/JobIcon.vue";
import LinkActions from "./ui/LinkActions.vue";
import SegmentedControl from "./ui/SegmentedControl.vue";
import SendButton from "./ui/SendButton.vue";
import ToggleSwitch from "./ui/ToggleSwitch.vue";

// Shares a pull or a whole file: what to share, names or numbers (with the members as the shared page will show
// them), how long to keep it, where it goes and how big it is. The page encrypts the report, uploads it and shows the
// link once; "My shares" on the home page keeps it after that.
export type ShareChoice = Readonly<{
  id: string;
  kind: "window" | "file";
  label: string;
  // What it holds, under its kind: the pull, or the log's day and fights.
  sub?: string | undefined;
}>;
// A log the page cannot share yet or at all: its report is still being read, or reading stopped or failed.
export type ShareBlock = Readonly<{
  file: string;
  reason: "reading" | "incomplete";
}>;
export type ShareResult =
  | { ok: true; link: string; share: MyShare; kept: boolean }
  | { ok: false; problem: SharingProblem };

const props = defineProps<{
  choices: readonly ShareChoice[];
  blocked: readonly ShareBlock[];
  share: (
    choice: string,
    names: boolean,
    retention: RetentionDays,
  ) => Promise<ShareResult>;
  remove: (id: string) => Promise<SharingProblem | undefined>;
  preview?: (choice: string, names: boolean) => readonly PreviewMember[];
  // The size in bytes of the share as it would be sent, encrypted on this device; undefined when it cannot tell.
  measure?: (choice: string, names: boolean) => Promise<number | undefined>;
}>();
const { t } = useI18n();
const { date, number } = useFormat();
const dialog = ref<HTMLDialogElement>();
const linkField = ref<HTMLInputElement>();
const choice = ref(props.choices[0]?.id ?? "");
const names = ref(false);
const retention = ref<RetentionDays>(DEFAULT_RETENTION_DAYS);
const state = ref<"form" | "preparing" | "done" | "deleting" | "deleted">(
  "form",
);
const problem = ref<SharingProblem>();
const made = ref<Extract<ShareResult, { ok: true }>>();
const members = computed(() =>
  choice.value ? (props.preview?.(choice.value, names.value) ?? []) : [],
);
const shownName = (m: PreviewMember) =>
  m.name ?? t("player", { n: m.number ?? m.player });
const days = computed(() =>
  RETENTION_DAYS.map((d) => ({
    key: String(d),
    label: t("share.days", { n: d }, d),
  })),
);
const dayKey = computed({
  get: () => String(retention.value),
  set: (v: string) => {
    retention.value = Number(v) as RetentionDays;
  },
});
const { size, update: measureSize } = shareSize(() => props.measure);
watch([choice, names], ([c, n]) => {
  if (state.value === "form") void measureSize(c, n);
});
const sizeText = computed(() => {
  const b = size.value;
  if (b === undefined) return t("share.sizeUnknown");
  return b < 1024 * 1024
    ? t("share.sizeKb", { n: number(Math.max(1, Math.round(b / 1024))) })
    : t("share.sizeMb", { n: (b / 1024 / 1024).toFixed(1) });
});
const host = globalThis.location?.host ?? "";

// Opens on a fresh form with the first choice (the pull on screen, or the file) and names off.
function open(first?: string) {
  choice.value = first ?? props.choices[0]?.id ?? "";
  names.value = false;
  retention.value = DEFAULT_RETENTION_DAYS;
  state.value = "form";
  problem.value = undefined;
  made.value = undefined;
  void measureSize(choice.value, names.value);
  dialog.value?.showModal();
}
defineExpose({ open });

async function submit() {
  if (state.value !== "form") return;
  problem.value = undefined;
  state.value = "preparing";
  const result = await props.share(choice.value, names.value, retention.value);
  if (!result.ok) {
    problem.value = result.problem;
    state.value = "form";
    return;
  }
  made.value = result;
  state.value = "done";
  await nextTick();
  linkField.value?.focus();
  linkField.value?.select();
}
// Back to the choices, to make another link; the one made stays in "My shares".
function again() {
  state.value = "form";
  made.value = undefined;
  problem.value = undefined;
  void measureSize(choice.value, names.value);
}
async function deleteMade() {
  if (!made.value || state.value !== "done") return;
  problem.value = undefined;
  state.value = "deleting";
  problem.value = await props.remove(made.value.share.id);
  state.value = problem.value ? "done" : "deleted";
}
// While the report is being encrypted and sent, the dialog stays: closing it would hide where the link appears.
const onCancel = (event: Event) => {
  if (state.value === "preparing" || state.value === "deleting")
    event.preventDefault();
};
</script>

<template>
  <dialog
    ref="dialog"
    class="share"
    aria-labelledby="share-title"
    @cancel="onCancel"
  >
    <header class="head">
      <svg class="cloud" viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 18a4.5 4.5 0 0 1-.5-9A6 6 0 0 1 18 8.5a4 4 0 0 1-.5 9.5" />
        <path d="M12 12v8" />
        <path d="m9 15 3-3 3 3" />
      </svg>
      <h1 id="share-title">{{ t("share.title") }}</h1>
      <button
        type="button"
        class="btn icon"
        :aria-label="t('share.close')"
        :disabled="state === 'preparing' || state === 'deleting'"
        @click="dialog?.close()"
      >
        ✕
      </button>
    </header>
    <form
      v-if="state === 'form' || state === 'preparing'"
      class="form"
      @submit.prevent="submit"
    >
      <p v-for="b in blocked" :key="b.file" class="hint">
        {{
          b.reason === "reading"
            ? t("share.blockedReading", { file: b.file })
            : t("share.blockedIncomplete", { file: b.file })
        }}
      </p>
      <template v-if="choices.length > 0">
        <fieldset :disabled="state === 'preparing'" class="scopes">
          <legend>{{ t("share.scope") }}</legend>
          <label v-for="c in choices" :key="c.id" class="scope">
            <input
              v-model="choice"
              class="visually-hidden"
              type="radio"
              name="share-scope"
              :value="c.id"
            >
            <span>
              <b>{{
                c.kind === "window"
                  ? t("share.scopePull")
                  : t("share.scopeFile")
              }}</b>
              <small>{{ c.sub ?? c.label }}</small>
            </span>
          </label>
        </fieldset>
        <div class="names">
          <div class="names-head">
            <div class="names-title">
              <b id="share-names">{{ t("share.names") }}</b>
              <InfoTip :label="t('share.names')">
                {{ t("share.namesHint") }}
                {{ t("share.namesOff") }}
              </InfoTip>
            </div>
            <ToggleSwitch
              v-model="names"
              :label="t('share.names')"
              label-hidden
              :disabled="state === 'preparing'"
            />
          </div>
          <ul
            v-if="members.length"
            class="preview"
            :aria-label="t('share.preview')"
          >
            <li v-for="m in members" :key="m.player">
              <JobIcon :abbreviation="m.abbreviation" :size="18" />
              {{ shownName(m) }}
            </li>
          </ul>
          <p v-if="names" class="hint">{{ t("share.namesOn") }}</p>
        </div>
        <div class="days">
          <span class="legend" aria-hidden="true">{{
            t("share.retention")
          }}</span>
          <SegmentedControl
            v-model="dayKey"
            :options="days"
            :label="t('share.retention')"
          />
        </div>
        <div class="where">
          <svg class="lock" viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          <p>
            <b>{{ t("share.sendTo", { host }) }}</b>{{ t("members.dpsSep") }}{{
              sizeText
            }}
          </p>
          <p class="hint">{{ t("share.where") }}</p>
        </div>
        <p v-if="problem" class="problem" role="alert">
          {{ t(`shareError.${problem}`) }}
        </p>
        <p
          class="status"
          :class="{ active: state === 'preparing' }"
          role="status"
        >
          <span
            v-if="state === 'preparing'"
            class="spinner"
            aria-hidden="true"
          ></span>
          {{ state === "preparing" ? t("share.preparing") : "" }}
        </p>
      </template>
      <div v-if="choices.length === 0" class="buttons">
        <button type="button" class="btn" autofocus @click="dialog?.close()">
          {{ t("share.close") }}
        </button>
      </div>
      <div v-else class="buttons">
        <button
          type="button"
          class="btn"
          :disabled="state === 'preparing'"
          @click="dialog?.close()"
        >
          {{ t("share.cancel") }}
        </button>
        <SendButton
          type="submit"
          class="primary"
          :label="t('share.send')"
          :disabled="state === 'preparing' || !choice"
          autofocus
        />
      </div>
    </form>
    <div v-else-if="made && state !== 'deleted'" class="done">
      <p class="made">
        {{
          t(
            "share.made",
            { n: made.share.retention, date: date(made.share.expiresAt) },
            made.share.retention,
          )
        }}
      </p>
      <div class="link-row">
        <label class="link">
          <span class="visually-hidden">{{ t("share.link") }}</span>
          <input
            ref="linkField"
            type="text"
            readonly
            :value="made.link"
            spellcheck="false"
            @focus="($event.target as HTMLInputElement).select()"
          >
        </label>
        <LinkActions :link="made.link" regular />
      </div>
      <p class="warning">{{ t("share.warning") }}</p>
      <p v-if="!made.kept" class="hint">{{ t("share.notKept") }}</p>
      <p v-if="problem" class="problem" role="alert">
        {{ t(`shareError.${problem}`) }}
      </p>
      <div class="buttons">
        <button
          type="button"
          class="btn"
          :disabled="state === 'deleting'"
          @click="deleteMade"
        >
          {{ t("share.delete") }}
        </button>
        <button
          type="button"
          class="btn"
          :disabled="state === 'deleting'"
          @click="again"
        >
          {{ t("share.again") }}
        </button>
      </div>
    </div>
    <div v-else class="done">
      <p role="status">{{ t("share.deleted") }}</p>
      <div class="buttons">
        <button
          type="button"
          class="btn primary"
          autofocus
          @click="dialog?.close()"
        >
          {{ t("share.close") }}
        </button>
      </div>
    </div>
  </dialog>
</template>

<style scoped>
p {
  margin: 0;
}
/* As the board: a white panel; the title and the buttons are set off by rules across it. */
.share {
  box-sizing: border-box;
  width: min(520px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 0;
  border: var(--bw) solid var(--line);
  border-radius: 16px;
  background: var(--panel);
  color: var(--text);
}
.share:modal {
  overscroll-behavior: contain;
}
.share::backdrop {
  overflow: hidden;
  overscroll-behavior: contain;
  background: var(--overlay);
}
.head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: var(--bw) solid var(--hair);
}
.cloud,
.lock {
  flex: none;
  width: 22px;
  height: 22px;
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
h1 {
  flex: 1;
  margin: 0;
  font-size: 19px;
  font-weight: 700;
}
.form,
.done {
  display: grid;
  gap: 20px;
  padding: 20px 20px 0;
}
fieldset {
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
legend,
.legend {
  margin-bottom: 6px;
  padding: 0;
  font-weight: 600;
  font-size: 14px;
}
/* Each scope is a card; the chosen one takes the accent. */
.scopes {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 200px), 1fr));
  gap: 8px;
}
.scope {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 10px 12px;
  border: 2px solid var(--line);
  border-radius: var(--r);
  background: var(--panel);
  cursor: pointer;
}
.scope:has(input:checked) {
  border-color: var(--accent);
  background: color-mix(in srgb, var(--accent) 7%, var(--panel));
}
.scope:has(input:focus-visible) {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.scope small {
  display: block;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.names {
  display: grid;
  gap: 8px;
}
.names-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.names-title {
  display: flex;
  align-items: center;
  flex: 1;
  gap: 8px;
  min-width: 0;
}
.preview {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
@supports (flex-wrap: balance) {
  .preview {
    flex-wrap: balance;
  }
}
.preview li {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 3px 10px 3px 5px;
  border: var(--bw) solid var(--line);
  border-radius: 999px;
  background: var(--panel);
  font-size: 13px;
  overflow-wrap: anywhere;
}
.days {
  display: grid;
  justify-items: start;
}
.where {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  gap: 4px 12px;
  padding: 14px 18px;
  border: var(--bw) solid color-mix(in srgb, var(--accent) 25%, var(--panel));
  border-radius: 10px;
  background: var(--soft);
  font-size: 14px;
}
.where .lock {
  grid-row: 1 / 3;
  width: 20px;
  margin-top: 2px;
}
.where p {
  min-width: 0;
  overflow-wrap: anywhere;
}
.hint {
  margin: 0;
}
/* An empty live region stays in the page for screen readers but takes no room. */
.status:not(.active) {
  position: absolute;
}
.status.active {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--soft);
  color: var(--accent);
}
.spinner {
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
}
@media (prefers-reduced-motion: no-preference) {
  .spinner {
    animation: spin 0.8s linear infinite;
  }
}
@keyframes spin {
  to {
    transform: rotate(1turn);
  }
}
.hint {
  color: var(--muted);
  font-size: 13px;
}
.made {
  font-weight: 600;
}
.warning {
  padding: 8px 10px;
  border-inline-start: 3px solid var(--hold);
  background: var(--soft);
  font-size: 13px;
}
.problem {
  color: var(--bad);
}
.link input {
  width: 100%;
  box-sizing: border-box;
  min-height: 36px;
  font: 13px var(--mono, monospace);
}
.link-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 0;
}
.link {
  flex: 1 1 auto;
  min-width: 0;
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 10px;
  margin: 0 -20px;
  padding: 16px 20px;
  border-top: var(--bw) solid var(--hair);
}
</style>
