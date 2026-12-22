<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { type Entry, fileKey, REGIONS } from "./entry";
import { useFormat } from "./format";
import { routePath } from "./route";
import { freshness, readable, type SavedMeta, summaryOf } from "./saved";
import { summarize } from "./saved-state";
import { OTHER_VERSION, supportOf, VERIFIED, VERSIONS } from "./support";
import ContentCard from "./ui/ContentCard.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";
import SectionTitle from "./ui/SectionTitle.vue";
import StatusCard from "./ui/StatusCard.vue";
import TabStrip from "./ui/TabStrip.vue";
import VerifyMark from "./ui/VerifyMark.vue";

// The home page: where to put a log, then the logs on this device (reading now or saved) and the shares made here.
// A row opens its log's fights; "pick several" opens some together.
const props = defineProps<{
  entries: readonly Entry[];
  // Rows of unsaved files the player removed from the list.
  hidden: ReadonlySet<string>;
  duplicates: number;
  saved: readonly SavedMeta[];
  savedStatus: "loading" | "ready" | "unavailable" | "blocked" | "closed";
  savedProblem: "failed" | undefined;
  shareCount: number;
  // The report just deleted, while it can still be put back.
  deleted: { title: string; undo: boolean } | undefined;
}>();
const emit = defineEmits<{
  open: [files: FileList | null];
  sample: [];
  show: [keys: string[]];
  stop: [];
  dismiss: [key: string];
  patch: [index: number, change: Partial<Entry>];
  patchSaved: [id: string, change: { region?: string; version?: string }];
  deleteSaved: [id: string, title: string];
  undo: [];
  forget: [];
}>();
const { t } = useI18n();
const { list, remaining, monthDay } = useFormat();

type Chip = {
  text: string;
  tone?: "good" | "bad" | "warn" | "hold" | undefined;
};
type Row = {
  key: string;
  title: string;
  when: number | undefined;
  href: string | undefined;
  openable: boolean;
  entry: number | undefined;
  id: string | undefined;
  header: Entry["header"];
  region: string;
  version: string;
  chips: Chip[];
  progress: number | undefined;
  note: Chip | undefined;
  action: "stop" | "delete" | "dismiss" | undefined;
};

const summaryChips = (
  s: ReturnType<typeof summaryOf>,
  fights: number,
): Chip[] => {
  if (!s || s.pulls === 0)
    return [{ text: t("file.fights", { n: fights }, fights) }];
  const out: Chip[] = [{ text: t("home.pulls", { n: s.pulls }, s.pulls) }];
  if (s.clears)
    out.push({ text: t("home.clears", { n: s.clears }), tone: "good" });
  if (s.bestWipe !== undefined)
    out.push({
      text: t("home.best", { hp: remaining(s.bestWipe) }),
      tone: "bad",
    });
  return out;
};
const titleOf = (zones: readonly string[] | undefined, name: string) =>
  zones?.length ? list(zones) : name;

// Files read in this visit that have no saved report: still reading, stopped, failed, or not kept.
const entryRows = computed<Row[]>(() =>
  props.entries.flatMap((e, i) => {
    const key = fileKey(e.file);
    const unsaved =
      e.state !== "done" ||
      e.partial ||
      (e.kept !== undefined && e.kept !== "saved");
    if (
      e.sample ||
      e.savedAt !== undefined ||
      props.hidden.has(key) ||
      !unsaved
    )
      return [];
    const s = e.report ? summarize(e.report) : undefined;
    const fights =
      e.report?.windows.filter((w) => w.status === "summary").length ?? 0;
    const note: Chip | undefined =
      e.state === "waiting"
        ? { text: t("file.waiting") }
        : e.state === "error"
          ? {
              text: e.failureKind
                ? t(`file.${e.failureKind}`)
                : t("file.error", { reason: e.failure }),
              tone: "bad",
            }
          : e.state === "done" && !e.report
            ? { text: t("file.notAct"), tone: "bad" }
            : e.partial && e.state === "done"
              ? { text: t("home.stopped") }
              : e.kept && e.kept !== "saved"
                ? {
                    text: t(`kept.${e.kept}`),
                    tone: e.kept === "saving" ? undefined : "hold",
                  }
                : undefined;
    return [
      {
        key,
        title: titleOf(s?.zones, e.file.name),
        when: s?.startMs ?? e.file.lastModified,
        href: undefined,
        openable: fights > 0,
        entry: i,
        id: undefined,
        header: e.header,
        region: e.region,
        version: e.version,
        chips: e.report && e.state !== "reading" ? summaryChips(s, fights) : [],
        progress:
          e.state === "reading" ? e.read / (e.file.size || 1) : undefined,
        note,
        action:
          e.state === "reading" || e.state === "waiting" ? "stop" : "dismiss",
      },
    ];
  }),
);
const savedRows = computed<Row[]>(() =>
  props.saved.map((m) => {
    const ok = readable(m);
    const s = ok ? summaryOf(m) : undefined;
    const fresh = freshness(m);
    const chips = ok ? summaryChips(s, m.fights) : [];
    if (fresh !== "current")
      chips.push({
        text: t(`home.${fresh}`, { v: m.analysis }),
        tone: fresh === "older" ? "warn" : "hold",
      });
    return {
      key: m.id,
      title: titleOf(s?.zones, m.name),
      when: ok ? (s?.startMs ?? m.lastModified) : undefined,
      href: m.ref ? routePath({ kind: "log", refs: [m.ref] }) : undefined,
      openable: fresh === "current" || fresh === "older",
      entry: undefined,
      id: m.id,
      header: ok ? m.header : undefined,
      region: ok ? m.region : "",
      version: ok ? m.version : "",
      chips,
      progress: undefined,
      note: undefined,
      action: "delete" as const,
    };
  }),
);
const rows = computed(() => [...entryRows.value, ...savedRows.value]);

const regionText = (region: string) =>
  REGIONS.includes(region) ? t(`region.${region}`) : region;
const regionOf = (r: Row) => r.region || r.header?.region || "";
const support = (r: Row) => supportOf(r.header, r.region, r.version);
const change = (r: Row, key: "region" | "version", event: Event) => {
  const value = (event.target as HTMLSelectElement).value;
  if (r.entry !== undefined) emit("patch", r.entry, { [key]: value });
  else if (r.id !== undefined) emit("patchSaved", r.id, { [key]: value });
};
const remove = (r: Row) => {
  if (r.action === "stop") emit("stop");
  else if (r.action === "dismiss") emit("dismiss", r.key);
  else if (r.id !== undefined) emit("deleteSaved", r.id, r.title);
};
const actionLabel = (r: Row) =>
  r.action === "stop"
    ? t("files.stop")
    : r.action === "dismiss"
      ? t("home.dismissOf", { title: r.title })
      : t("home.deleteOf", { title: r.title });

const tab = ref("logs");
const tabs = computed(() => [
  { key: "logs", label: t("home.logs"), badge: rows.value.length },
  { key: "shares", label: t("myShares.heading"), badge: props.shareCount },
]);
// Several logs opened together; a row is picked by its key.
const picking = ref(false);
const picked = ref<string[]>([]);
const togglePick = (key: string) => {
  picked.value = picked.value.includes(key)
    ? picked.value.filter((k) => k !== key)
    : [...picked.value, key];
};
const stopPicking = () => {
  picking.value = false;
  picked.value = [];
};
const showPicked = () => {
  const keys = rows.value
    .map((r) => r.key)
    .filter((k) => picked.value.includes(k));
  stopPicking();
  emit("show", keys);
};
// A plain click opens in the page; a modified one (new tab) follows the link.
const openRow = (event: MouseEvent, r: Row) => {
  if (
    event.button ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  if (r.openable) emit("show", [r.key]);
};

const pick = (event: Event) => {
  const input = event.target as HTMLInputElement;
  emit("open", input.files);
  input.value = "";
};

// The undo offer stays ten seconds. The deleted row took focus with it, so focus goes to the offer,
// and back to the list once the offer closes.
let timer: ReturnType<typeof setTimeout> | undefined;
const toast = useTemplateRef<HTMLElement>("toast");
watch(
  () => props.deleted,
  async (d) => {
    clearTimeout(timer);
    if (d) timer = setTimeout(() => emit("forget"), 10_000);
    const lost = document.activeElement === document.body;
    const inside = toast.value?.contains(document.activeElement) ?? false;
    await nextTick();
    if (d && lost) toast.value?.querySelector("button")?.focus();
    else if (!d && (lost || inside))
      document.getElementById("home-tab-logs")?.focus();
  },
);
onBeforeUnmount(() => clearTimeout(timer));
</script>

<template>
  <div class="home">
    <h1 class="visually-hidden">Mneme</h1>
    <section class="drop" :aria-label="t('home.drop')">
      <svg class="file-icon" aria-hidden="true" viewBox="0 0 24 24">
        <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
        <path d="M14 3v5h5M12 18v-6M9 14l3-3 3 3" />
      </svg>
      <div class="drop-text">
        <p class="drop-title">{{ t("home.drop") }}</p>
        <p>{{ t("home.where") }}</p>
        <p class="lock">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          {{ t("home.lock") }}
        </p>
        <p class="hint">{{ t("files.sampleNote") }}</p>
      </div>
      <div class="drop-actions">
        <label class="btn primary big">
          {{ t("files.choose") }}
          <input type="file" accept=".log,.txt" multiple @change="pick">
        </label>
        <button type="button" class="btn big" @click="emit('sample')">
          {{ t("files.sample") }}
        </button>
      </div>
    </section>
    <p v-if="duplicates > 0" class="note" role="status">
      {{ t("files.duplicates", { n: duplicates }, duplicates) }}
    </p>

    <section class="lists" :aria-label="t('home.lists')">
      <TabStrip
        v-model="tab"
        :tabs="tabs"
        :label="t('home.lists')"
        id-prefix="home"
      >
        <template
          v-if="tab === 'logs' && rows.filter((r) => r.openable).length > 1"
          #tools
        >
          <button
            v-if="!picking"
            type="button"
            class="btn"
            @click="picking = true"
          >
            {{ t("home.pick") }}
          </button>
          <template v-else>
            <button type="button" class="btn" @click="stopPicking">
              {{ t("saved.cancel") }}
            </button>
            <button
              type="button"
              class="btn primary"
              :disabled="picked.length === 0"
              @click="showPicked"
            >
              {{ t("home.showPicked", { n: picked.length }, picked.length) }}
            </button>
          </template>
        </template>
      </TabStrip>

      <div
        v-show="tab === 'logs'"
        id="home-panel-logs"
        role="tabpanel"
        aria-labelledby="home-tab-logs"
        class="panel"
      >
        <p v-if="savedStatus === 'unavailable'" class="note">
          {{ t("saved.unavailable") }}
        </p>
        <p v-else-if="savedStatus === 'blocked'" class="note">
          {{ t("saved.blocked") }}
        </p>
        <p v-else-if="savedStatus === 'closed'" class="note">
          {{ t("saved.closed") }}
        </p>
        <p v-if="savedProblem" class="note" role="alert">
          {{ t(`saved.${savedProblem}`) }}
        </p>
        <StatusCard
          v-if="rows.length === 0 && savedStatus !== 'loading'"
          :title="t('home.empty')"
          :body="t('home.emptyBody')"
        >
          <label class="btn primary">
            {{ t("files.choose") }}
            <input type="file" accept=".log,.txt" multiple @change="pick">
          </label>
          <button type="button" class="btn" @click="emit('sample')">
            {{ t("files.sample") }}
          </button>
        </StatusCard>
        <ul v-else class="rows" :class="{ picking }">
          <li v-for="r in rows" :key="r.key" class="row">
            <input
              v-if="picking && r.openable"
              type="checkbox"
              class="check"
              :checked="picked.includes(r.key)"
              :aria-label="t('home.pickOf', { title: r.title })"
              @change="togglePick(r.key)"
            >
            <span v-else-if="picking" class="check"></span>
            <span class="date" aria-hidden="true">
              <template v-if="r.when !== undefined">
                <small>{{ monthDay(r.when).month }}</small>
                <b>{{ monthDay(r.when).day }}</b>
              </template>
            </span>
            <div class="main">
              <a
                v-if="r.openable && r.href && !picking"
                class="open"
                :href="r.href"
                @click="openRow($event, r)"
                >{{
                  r.title
                }}</a
              >
              <button
                v-else-if="r.openable && !picking"
                type="button"
                class="open"
                @click="emit('show', [r.key])"
              >
                {{ r.title }}
              </button>
              <span v-else class="open">{{ r.title }}</span>
              <span v-if="r.progress !== undefined" class="reading">
                <span class="track" aria-hidden="true"
                  ><span
                    :style="{ width: `${r.progress * 100}%` }"
                  ></span></span
                >
                {{ t("home.reading", { p: Math.floor(r.progress * 100) }) }}
              </span>
              <span v-if="r.chips.length || r.note" class="chips">
                <span
                  v-for="c in r.chips"
                  :key="c.text"
                  class="tag"
                  :class="c.tone"
                  >{{
                    c.text
                  }}</span
                >
                <span
                  v-if="r.note"
                  class="row-note"
                  :class="r.note.tone"
                  :role="r.note.tone === 'bad' ? 'alert' : undefined"
                  >{{
                    r.note.text
                  }}</span
                >
              </span>
            </div>
            <span v-if="r.header" class="game">
              <select
                v-if="!regionOf(r)"
                class="ask"
                :aria-label="t('files.regionOf', { file: r.title })"
                @change="change(r, 'region', $event)"
              >
                <option value="">{{ t("home.pickRegion") }}</option>
                <option v-for="key in REGIONS" :key="key" :value="key">
                  {{ regionText(key) }}
                </option>
              </select>
              <span v-else>{{ regionText(regionOf(r)) }}</span>
              <select
                v-if="!r.version"
                class="ask"
                :aria-label="t('files.versionOf', { file: r.title })"
                @change="change(r, 'version', $event)"
              >
                <option value="">{{ t("home.pickVersion") }}</option>
                <option v-for="v in VERSIONS" :key="v" :value="v">
                  {{ v }}
                </option>
                <option :value="OTHER_VERSION">
                  {{ t("files.otherVersion") }}
                </option>
              </select>
              <span v-else>{{
                r.version === OTHER_VERSION
                  ? t("files.otherVersion")
                  : r.version
              }}</span>
            </span>
            <span v-else class="game"></span>
            <span class="verify">
              <VerifyMark v-if="r.header && r.version" :support="support(r)" />
            </span>
            <button
              v-if="r.action"
              type="button"
              class="icon"
              :aria-label="actionLabel(r)"
              :disabled="r.action === 'delete' && savedStatus !== 'ready'"
              @click="remove(r)"
            >
              <svg
                v-if="r.action === 'stop'"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <circle cx="12" cy="12" r="9" />
                <rect x="9" y="9" width="6" height="6" rx="1" class="fill" />
              </svg>
              <svg
                v-else-if="r.action === 'delete'"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
              </svg>
              <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                <path d="M6 6l12 12M18 6 6 18" />
              </svg>
            </button>
          </li>
        </ul>
        <p class="note">{{ t("saved.note") }}</p>
      </div>
      <div
        v-show="tab === 'shares'"
        id="home-panel-shares"
        role="tabpanel"
        aria-labelledby="home-tab-shares"
        class="panel"
      >
        <slot name="shares" />
      </div>
    </section>

    <section id="privacy" class="block" aria-labelledby="privacy-title">
      <SectionTitle id="privacy-title" :title="t('home.privacy')" />
      <p class="text">{{ t("home.privacyText") }}</p>
    </section>

    <section id="support" class="block" aria-labelledby="support-title">
      <SectionTitle id="support-title" :title="t('home.support')" />
      <ContentCard flush tag="div">
        <ScrollRegion :label="t('home.support')">
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("files.region") }}</th>
                <th scope="col">{{ t("files.version") }}</th>
                <th scope="col">{{ t("home.plugin") }}</th>
                <th scope="col">{{ t("home.samples") }}</th>
                <th scope="col">{{ t("files.support") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="v in VERIFIED" :key="`${v.region}${v.version}`">
                <td>{{ regionText(v.region) }}</td>
                <td>{{ v.version }}</td>
                <td>{{ v.plugin }}</td>
                <td>
                  {{ t("home.sampleCount", { n: v.samples }, v.samples) }}
                </td>
                <td><span class="tag good">{{ t("home.verified") }}</span></td>
              </tr>
              <tr>
                <td>{{ t("home.otherRegions") }}</td>
                <td>{{ t("home.otherVersions") }}</td>
                <td>—</td>
                <td>—</td>
                <td>
                  <span class="tag warn">{{ t("home.unverified") }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </ContentCard>
      <p class="note">{{ t("home.supportNote") }}</p>
    </section>

    <section id="method" class="block" aria-labelledby="method-title">
      <SectionTitle id="method-title" :title="t('home.method')" />
      <div class="methods">
        <details
          v-for="k in [
            'fights',
            'dps',
            'metrics',
            'healing',
            'deaths',
            'statuses',
            'data',
          ]"
          :key="k"
          class="method"
        >
          <summary>{{ t(`method.${k}.title`) }}</summary>
          <p>{{ t(`method.${k}.text`) }}</p>
        </details>
      </div>
    </section>

    <div v-if="deleted" ref="toast" class="toast" role="status">
      <p>
        <strong>{{ t("home.deleted", { title: deleted.title }) }}</strong>
        {{ t(deleted.undo ? "home.deletedUndo" : "home.deletedNote") }}
      </p>
      <button
        v-if="deleted.undo"
        type="button"
        class="btn primary"
        @click="emit('undo')"
      >
        {{ t("home.undo") }}
      </button>
      <button
        type="button"
        class="icon"
        :aria-label="t('home.later')"
        @click="emit('forget')"
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.home {
  display: grid;
  gap: 36px;
  padding-top: 16px;
}
.home > * {
  min-width: 0;
}
/* The one dashed box that is not an estimate: where a file can be dropped. */
.drop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 16px 24px;
  padding: clamp(20px, 4vw, 28px) clamp(16px, 4vw, 32px);
  border: 3px dashed var(--line);
  border-radius: 16px;
  background: var(--panel);
}
.drop p {
  margin: 0;
}
.file-icon {
  flex: none;
  width: 52px;
  height: 52px;
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.drop-text {
  display: grid;
  flex: 1 1 260px;
  gap: 6px;
  font-size: var(--fs-body);
}
.drop-title {
  font-size: var(--fs-value);
  font-weight: 700;
}
.lock {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
}
.lock svg {
  width: 14px;
  height: 14px;
  fill: none;
  stroke: currentColor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.hint {
  color: var(--muted);
  font-size: var(--fs-label);
}
.drop-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
}
.big {
  min-height: 48px;
  padding-inline: 22px;
  font-size: 16px;
}
label.btn {
  position: relative;
}
label.btn:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
input[type="file"] {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.lists,
.panel {
  display: grid;
  gap: 12px;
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
.row {
  position: relative;
  display: grid;
  grid-template-columns: 52px minmax(0, 1fr) 120px 96px var(--hit);
  grid-template-areas: "date main game verify act";
  align-items: center;
  column-gap: 14px;
  min-height: 76px;
  padding: 10px 12px 10px 16px;
  border-bottom: 1px solid var(--hair);
}
.row:last-child {
  border-bottom: 0;
}
.row:hover {
  background: var(--raise);
}
.picking .row {
  grid-template-columns: 24px 52px minmax(0, 1fr) 120px 96px var(--hit);
  grid-template-areas: "check date main game verify act";
}
.check {
  grid-area: check;
  width: 20px;
  height: 20px;
  margin: 0;
}
.date {
  grid-area: date;
  display: grid;
  text-align: center;
  line-height: 1.1;
}
.date small {
  color: var(--muted);
  font-size: var(--fs-label);
}
.date b {
  font-size: var(--fs-value);
}
.main {
  grid-area: main;
  display: grid;
  gap: 6px;
  min-width: 0;
}
.open {
  justify-self: start;
  max-width: 100%;
  color: inherit;
  font-size: 16px;
  font-weight: 600;
  text-align: start;
  text-decoration: none;
  overflow-wrap: anywhere;
}
a.open:hover,
button.open:hover {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
/* The title opens the row, and the whole row is its target. */
:is(a, button).open::after {
  content: "";
  position: absolute;
  inset: 0;
}
.row :is(select, .icon, .verify, input) {
  position: relative;
  z-index: 1;
}
.reading {
  display: flex;
  align-items: center;
  gap: 10px;
  color: var(--muted);
  font-size: 13px;
}
.track {
  width: 160px;
  max-width: 40%;
  height: 6px;
  border-radius: 3px;
  background: var(--hair);
  overflow: hidden;
}
.track span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.chips {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.row-note {
  color: var(--muted);
  font-size: 13px;
}
.row-note.bad {
  color: var(--bad);
}
.row-note.hold {
  color: var(--hold);
}
.game {
  grid-area: game;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  color: var(--muted);
  font-size: var(--fs-body);
  white-space: nowrap;
}
.game > span + span::before {
  content: "・";
}
select.ask {
  min-height: var(--hit);
  max-width: 9em;
  border: 1.5px solid var(--hold);
  color: var(--hold);
  font-weight: 600;
}
.verify {
  grid-area: verify;
  justify-self: center;
}
.icon {
  grid-area: act;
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
.icon .fill {
  fill: currentColor;
  stroke: none;
}
/* Narrow: the game and the verified mark go under the title. */
@container (max-width: 560px) {
  .row,
  .picking .row {
    grid-template-columns: 44px minmax(0, 1fr) var(--hit);
    grid-template-areas:
      "date main act"
      "date game act"
      "date verify act";
    row-gap: 4px;
  }
  .picking .row {
    grid-template-columns: 24px 44px minmax(0, 1fr) var(--hit);
    grid-template-areas:
      "check date main act"
      "check date game act"
      "check date verify act";
  }
  .verify {
    justify-self: start;
  }
  .verify:empty {
    display: none;
  }
}
.note {
  margin: 0;
}
.block {
  display: grid;
  gap: 16px;
}
.text {
  margin: 0;
  color: var(--muted);
  line-height: 1.7;
}
.methods {
  display: grid;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
.method + .method {
  border-top: 1px solid var(--hair);
}
.method summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: var(--hit);
  padding: 0 16px;
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.method summary::-webkit-details-marker {
  display: none;
}
.method summary::before {
  content: "›";
  color: var(--muted);
  font-size: 18px;
  @media (prefers-reduced-motion: no-preference) {
    transition: rotate var(--motion-quick) var(--ease-out);
  }
}
.method[open] summary::before {
  rotate: 90deg;
}
.method p {
  margin: 0;
  padding: 0 16px 16px 34px;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.7;
}
.toast {
  position: fixed;
  inset-inline: 12px;
  bottom: 16px;
  z-index: 20;
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: 560px;
  margin-inline: auto;
  padding: 12px 12px 12px 16px;
  border: var(--bw) solid var(--line);
  border-inline-start: 4px solid var(--accent);
  border-radius: var(--r);
  background: var(--panel);
  box-shadow: var(--shadow, 0 8px 24px rgb(0 0 0 / 0.18));
}
.toast p {
  flex: 1;
  margin: 0;
  font-size: 13px;
}
.toast strong {
  display: block;
  font-size: var(--fs-body);
}
.toast .btn {
  min-height: var(--hit);
}
</style>
