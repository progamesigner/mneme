<script setup lang="ts">
import {
  DEFAULT_RETENTION_DAYS,
  RETENTION_DAYS,
  type RetentionDays,
} from "@review/api/protocol";
import { nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "./format";
import type { MyShare } from "./my-shares";
import type { SharingProblem } from "./share-flow";
import { hasShareSheet } from "./share-sheet";
import LinkActions from "./ui/LinkActions.vue";

// Shares a pull or a whole file: what to share, names or numbers, how long to keep it, and what a link means. The
// page encrypts the report, uploads it and shows the link once; "My shares" on the home page keeps it after that.
// Both "Share" (the system share menu) and "Copy link" make the link first, then do what they say with it.
export type ShareChoice = Readonly<{
  id: string;
  kind: "window" | "file";
  label: string;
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
}>();
const { t } = useI18n();
const { date } = useFormat();
const dialog = ref<HTMLDialogElement>();
const linkField = ref<HTMLInputElement>();
const choice = ref("");
const names = ref(false);
const retention = ref<RetentionDays>(DEFAULT_RETENTION_DAYS);
const state = ref<"form" | "preparing" | "done" | "deleting" | "deleted">(
  "form",
);
const problem = ref<SharingProblem>();
const made = ref<Extract<ShareResult, { ok: true }>>();
const sheet = hasShareSheet();
const actions = ref<InstanceType<typeof LinkActions>>();

// Opens on a fresh form with the first choice (the pull on screen, or the file) and names off.
function open(first?: string) {
  choice.value = first ?? props.choices[0]?.id ?? "";
  names.value = false;
  retention.value = DEFAULT_RETENTION_DAYS;
  state.value = "form";
  problem.value = undefined;
  made.value = undefined;
  dialog.value?.showModal();
}
defineExpose({ open });

async function submit(event: SubmitEvent) {
  if (state.value !== "form") return;
  const action =
    event.submitter instanceof HTMLElement &&
    event.submitter.dataset["action"] === "share"
      ? "share"
      : "copy";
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
  await actions.value?.run(action);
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
    <h1 id="share-title">{{ t("share.title") }}</h1>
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
        <fieldset :disabled="state === 'preparing'">
          <legend>{{ t("share.scope") }}</legend>
          <label v-for="c in choices" :key="c.id" class="option">
            <input
              v-model="choice"
              type="radio"
              name="share-scope"
              :value="c.id"
            >
            <span>
              {{
                c.kind === "window"
                  ? t("share.scopePull")
                  : t("share.scopeFile")
              }}
              <small>{{ c.label }}</small>
            </span>
          </label>
        </fieldset>
        <fieldset :disabled="state === 'preparing'">
          <legend>{{ t("share.namesLegend") }}</legend>
          <label class="option">
            <input
              v-model="names"
              type="checkbox"
              aria-describedby="share-names-note"
            >
            <span>{{ t("share.names") }}</span>
          </label>
          <p id="share-names-note" class="hint">
            {{ names ? t("share.namesOn") : t("share.namesOff") }}
          </p>
        </fieldset>
        <fieldset :disabled="state === 'preparing'" class="days">
          <legend>{{ t("share.retention") }}</legend>
          <label v-for="d in RETENTION_DAYS" :key="d" class="option">
            <input
              v-model="retention"
              type="radio"
              name="share-days"
              :value="d"
            >
            {{ t("share.days", { n: d }, d) }}
          </label>
        </fieldset>
        <p class="warning">{{ t("share.warning") }}</p>
        <p v-if="problem" class="problem" role="alert">
          {{ t(`shareError.${problem}`) }}
        </p>
        <p class="status" role="status">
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
        <button
          type="submit"
          class="btn"
          :class="{ primary: !sheet }"
          data-action="copy"
          :disabled="state === 'preparing' || !choice"
          :autofocus="!sheet"
        >
          {{ t("share.copy") }}
        </button>
        <button
          v-if="sheet"
          type="submit"
          class="btn primary"
          data-action="share"
          :disabled="state === 'preparing' || !choice"
          autofocus
        >
          {{ t("share.submit") }}
        </button>
      </div>
    </form>
    <div v-else-if="made && state !== 'deleted'" class="done">
      <label class="link">
        {{ t("share.link") }}
        <input
          ref="linkField"
          type="text"
          readonly
          :value="made.link"
          spellcheck="false"
          @focus="($event.target as HTMLInputElement).select()"
        >
      </label>
      <LinkActions ref="actions" :link="made.link" />
      <p>{{ t("share.expires", { date: date(made.share.expiresAt) }) }}</p>
      <p class="warning">{{ t("share.warning") }}</p>
      <p v-if="!made.kept" class="hint">{{ t("share.notKept") }}</p>
      <p v-else class="hint">{{ t("share.kept") }}</p>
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
          class="btn primary"
          :disabled="state === 'deleting'"
          @click="dialog?.close()"
        >
          {{ t("share.close") }}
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
.share {
  box-sizing: border-box;
  width: min(480px, calc(100vw - 24px));
  max-height: calc(100dvh - 24px);
  padding: 20px;
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  background: var(--bg);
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
h1 {
  margin: 0 0 12px;
  font-size: 18px;
  font-weight: 600;
}
.form,
.done {
  display: grid;
  gap: 14px;
}
fieldset {
  display: grid;
  gap: 6px;
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
legend {
  margin-bottom: 6px;
  padding: 0;
  font-weight: 600;
  font-size: 14px;
}
.option {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  min-height: 24px;
}
.option input {
  margin-top: 3px;
}
.option small {
  display: block;
  color: var(--muted);
  overflow-wrap: anywhere;
}
.days {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 20px;
}
.hint,
.status:empty {
  margin: 0;
}
.hint {
  color: var(--muted);
  font-size: 13px;
}
p {
  margin: 0;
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
.link {
  display: grid;
  gap: 4px;
  font-weight: 600;
  font-size: 14px;
}
.link input {
  width: 100%;
  box-sizing: border-box;
  min-height: 36px;
  font: 13px var(--mono, monospace);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
</style>
