<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  useTemplateRef,
  watch,
} from "vue";
import { Translation, useI18n } from "vue-i18n";
import { gameOf } from "./detect";
import { type Entry, fileKey, REGIONS } from "./entry";
import { useFormat } from "./format";
import { routePath } from "./route";
import { freshness, readable, type SavedMeta, summaryOf } from "./saved";
import { summarize } from "./saved-state";
import { OTHER_VERSION, supportOf, versionsOf } from "./support";
import DetectIcon from "./ui/DetectIcon.vue";
import IconButton from "./ui/IconButton.vue";
import InfoTip from "./ui/InfoTip.vue";
import MarkTip from "./ui/MarkTip.vue";
import StaleTip from "./ui/StaleTip.vue";
import TabStrip from "./ui/TabStrip.vue";
import VerifyMark from "./ui/VerifyMark.vue";

// The home page: where to put a log, then the logs on this device (reading now or saved) and the shares made here.
// A row opens its log's fights; "pick several" opens some together.
const props = defineProps<{
  entries: readonly Entry[];
  // Rows of unsaved files the player removed from the list.
  hidden: ReadonlySet<string>;
  // After choosing files: the rows of logs already listed, or of logs just read again with the latest analysis.
  notice:
    | { kind: "duplicate" | "updated"; keys: readonly string[] }
    | undefined;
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
  closeNotice: [];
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
  guess: Entry["guess"];
  chips: Chip[];
  progress: number | undefined;
  note: Chip | undefined;
  action: "stop" | "delete" | "dismiss" | undefined;
  // The older analysis version that computed a saved report.
  stale: number | undefined;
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

// Files read in this visit that have no saved report: still reading, stopped, failed, not an ACT log, or not kept.
const entryRow = (e: Entry, i: number): Row[] => {
  const key = fileKey(e.file);
  const unsaved =
    e.state !== "done" ||
    e.partial ||
    !e.report ||
    (e.kept !== undefined && e.kept !== "saved");
  if (e.sample || e.savedAt !== undefined || !unsaved) return [];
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
      header: e.report && e.header,
      region: e.region,
      version: e.version,
      guess: e.guess,
      chips: e.report && e.state !== "reading" ? summaryChips(s, fights) : [],
      progress: e.state === "reading" ? e.read / (e.file.size || 1) : undefined,
      note,
      action:
        e.state === "reading" || e.state === "waiting" ? "stop" : "dismiss",
      stale: undefined,
    },
  ];
};
const savedIds = computed(() => new Set(props.saved.map((m) => m.id)));
const entryRows = computed<Row[]>(() =>
  props.entries.flatMap((e, i) =>
    savedIds.value.has(fileKey(e.file)) || props.hidden.has(fileKey(e.file))
      ? []
      : entryRow(e, i),
  ),
);
const savedRows = computed<Row[]>(() =>
  props.saved.map((m) => {
    const ok = readable(m);
    const s = ok ? summaryOf(m) : undefined;
    const fresh = freshness(m);
    const chips = ok ? summaryChips(s, m.fights) : [];
    if (fresh === "newer" || fresh === "unknown")
      chips.push({ text: t(`home.${fresh}`), tone: "hold" });
    const row: Row = {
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
      guess: ok ? m.guess : undefined,
      chips,
      progress: undefined,
      note: undefined,
      action: "delete",
      stale: fresh === "older" ? m.analysis : undefined,
    };
    // The same log being read again, or whose new read failed or stopped: its progress or problem shows here,
    // and the saved report opens until a new one is read to the end.
    const i = props.entries.findIndex((e) => fileKey(e.file) === m.id);
    const e = props.entries[i];
    const [read] = e ? entryRow(e, i) : [];
    if (!e || !read) return row;
    const busy = e.state === "waiting" || e.state === "reading";
    const finished = e.state === "done" && !e.partial && e.report;
    return {
      ...row,
      chips: finished ? read.chips : row.chips,
      progress: read.progress,
      note: read.note,
      openable: finished ? read.openable : row.openable && !busy,
      action: busy ? "stop" : "delete",
    };
  }),
);
const rows = computed(() => [...entryRows.value, ...savedRows.value]);

const regionText = (region: string) =>
  REGIONS.includes(region) ? t(`region.${region}`) : region;
const support = (r: Row) => {
  const { region, version } = gameOf(r);
  return supportOf(r.header, region, version);
};
const versionText = (version: string) =>
  version === OTHER_VERSION ? t("files.otherVersion") : version;
// One picker for the game: region and version together, "繁中・7.3", with a mark beside it while it is a guess from the log.
// The guessed region, else the one from the plugin's setting (which can differ from the server), is listed first.
const gameValue = (r: Row) => {
  const { region, version } = gameOf(r);
  return version ? `${region}|${version}` : "";
};
const games = (r: Row) => {
  const first = r.guess?.region ?? r.header?.region;
  return [...new Set([...(first ? [first] : []), ...REGIONS])].map(
    (region) => ({
      region,
      options: [...versionsOf(region), OTHER_VERSION].map((v) => ({
        value: `${region}|${v}`,
        text: `${regionText(region)}${t("dotSep")}${versionText(v)}`,
      })),
    }),
  );
};
const pickGame = (r: Row, event: Event) => {
  const [region = "", version = ""] = (
    event.target as HTMLSelectElement
  ).value.split("|");
  if (!version) return;
  const change = { region, version };
  if (r.entry !== undefined) emit("patch", r.entry, change);
  else if (r.id !== undefined) emit("patchSaved", r.id, change);
};
const pullsText = (r: Row) => r.chips.find((c) => !c.tone)?.text ?? "";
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
// A phone row is one link; managing shows each row's delete or stop button in place of its arrow.
const editing = ref(false);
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

// The note after choosing files names a row as the row shows it; rows it means light up briefly, on the logs tab
// and scrolled into view (instantly when the player asks for less motion).
const noticeRows = computed(() =>
  (props.notice?.keys ?? []).flatMap((k) =>
    rows.value.filter((r) => r.key === k),
  ),
);
const noticeText = computed(() => {
  const n = props.notice;
  const [one] = noticeRows.value;
  if (!n || !one) return undefined;
  const kind = n.kind === "duplicate" ? "duplicate" : "updated";
  return noticeRows.value.length === 1
    ? t(`home.${kind}One`, { title: one.title })
    : t(`home.${kind}Many`, { n: noticeRows.value.length });
});
const flashed = ref<ReadonlySet<string>>(new Set());
let flashTimer: ReturnType<typeof setTimeout> | undefined;
const rowList = useTemplateRef<HTMLElement>("rowList");
watch(
  () => props.notice,
  async (n) => {
    clearTimeout(flashTimer);
    flashed.value = new Set(n?.kind === "duplicate" ? n.keys : []);
    if (n?.kind !== "duplicate") return;
    tab.value = "logs";
    await nextTick();
    const first = rowList.value?.querySelector<HTMLElement>(".row.flash");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    first?.scrollIntoView({
      block: "nearest",
      behavior: reduce ? "auto" : "smooth",
    });
    flashTimer = setTimeout(() => {
      flashed.value = new Set();
    }, 2_000);
  },
);
const openNoticed = (event: MouseEvent) => {
  const [r] = noticeRows.value;
  if (r) openRow(event, r);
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
onBeforeUnmount(() => {
  clearTimeout(timer);
  clearTimeout(flashTimer);
});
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
        <div class="drop-title">
          {{ t("home.drop") }}
          <InfoTip :label="t('home.whereLabel')">
            <Translation keypath="home.where">
              <template #file><code>Network_….log</code></template>
            </Translation>
          </InfoTip>
        </div>
        <p class="drag">{{ t("home.drag") }}</p>
        <p class="lock">
          <svg aria-hidden="true" viewBox="0 0 24 24">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          <span
            >{{ t("home.lock")
            }}<span class="many">{{ t("dotSep") + t("home.many") }}</span></span
          >
        </p>
      </div>
      <div class="drop-actions">
        <label class="btn primary choose">
          {{ t("files.choose") }}
          <input type="file" accept=".log,.txt" multiple @change="pick">
        </label>
        <button type="button" class="sample" @click="emit('sample')">
          {{ t("files.sample") }}
        </button>
      </div>
    </section>
    <div v-if="noticeText" class="notice" role="status">
      <p>
        {{ noticeText }}
        <a
          v-if="
            notice?.kind === 'duplicate' &&
            noticeRows.length === 1 &&
            noticeRows[0]?.openable
          "
          class="view"
          :href="noticeRows[0]?.href ?? '#'"
          @click="openNoticed"
          >{{
            t("home.viewReport")
          }}</a
        >
      </p>
      <IconButton :label="t('home.later')" @click="emit('closeNotice')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </IconButton>
    </div>

    <section class="lists" :aria-label="t('home.lists')">
      <TabStrip
        v-model="tab"
        :tabs="tabs"
        :label="t('home.lists')"
        id-prefix="home"
        counts
      >
        <template #tools>
          <slot v-if="tab === 'shares'" name="shares-tools" />
          <template v-if="tab === 'logs' && rows.length">
            <button
              type="button"
              class="btn tool edit"
              :aria-pressed="editing"
              @click="editing = !editing"
            >
              {{ editing ? t("home.editDone") : t("home.edit") }}
            </button>
            <template v-if="rows.filter((r) => r.openable).length > 1">
              <button
                v-if="!picking"
                type="button"
                class="btn tool pick"
                @click="picking = true"
              >
                {{ t("home.pick") }}
              </button>
              <template v-else>
                <button
                  type="button"
                  class="btn tool pick"
                  @click="stopPicking"
                >
                  {{ t("saved.cancel") }}
                </button>
                <button
                  type="button"
                  class="btn tool primary pick"
                  :disabled="picked.length === 0"
                  @click="showPicked"
                >
                  {{
                    t("home.showPicked", { n: picked.length }, picked.length)
                  }}
                </button>
              </template>
            </template>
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
        <div
          v-if="rows.length === 0 && savedStatus !== 'loading'"
          class="empty"
        >
          <h2>{{ t("home.empty") }}</h2>
          <p>{{ t("home.emptyBody") }}</p>
        </div>
        <ul v-else ref="rowList" class="rows" :class="{ picking, editing }">
          <li
            v-for="r in rows"
            :key="r.key"
            class="row"
            :class="{ flash: flashed.has(r.key) }"
          >
            <div class="zone">
              <input
                v-if="picking && r.openable"
                :id="`pick-${r.key}`"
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
                <label
                  v-if="picking && r.openable"
                  class="open"
                  :for="`pick-${r.key}`"
                  :title="r.title"
                  >{{
                    r.title
                  }}</label
                >
                <a
                  v-else-if="r.openable && r.href && !picking"
                  class="open"
                  :href="r.href"
                  :title="r.title"
                  @click="openRow($event, r)"
                  >{{
                    r.title
                  }}</a
                >
                <button
                  v-else-if="r.openable && !picking"
                  type="button"
                  class="open"
                  :title="r.title"
                  @click="emit('show', [r.key])"
                >
                  {{ r.title }}
                </button>
                <span v-else class="open" :title="r.title">{{ r.title }}</span>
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
                    class="chip"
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
                <span v-if="r.header" class="sub">
                  <select
                    :class="gameValue(r) ? 'picked small' : 'ask small'"
                    :value="gameValue(r)"
                    :aria-label="t('files.versionOf', { file: r.title })"
                    @change="pickGame(r, $event)"
                  >
                    <option v-if="!gameValue(r)" value="">
                      {{ t("home.needVersion") }} ▾
                    </option>
                    <template v-for="g in games(r)" :key="g.region">
                      <option
                        v-for="o in g.options"
                        :key="o.value"
                        :value="o.value"
                      >
                        {{ o.text }}
                      </option>
                    </template>
                  </select>
                  <MarkTip v-if="gameOf(r).guessed" :label="t('ui.guessedWhy')">
                    <template #icon><DetectIcon /></template>
                    {{ t("home.guessed") }}
                  </MarkTip>
                  <VerifyMark
                    v-if="gameValue(r)"
                    :support="support(r)"
                    place="list"
                  />
                  <StaleTip
                    v-if="r.stale !== undefined"
                    :v="r.stale"
                    look="icon"
                  />
                  <span v-if="pullsText(r)">{{ pullsText(r) }}</span>
                </span>
              </div>
              <span v-if="r.header" class="game">
                <VerifyMark
                  v-if="gameValue(r)"
                  :support="support(r)"
                  place="list"
                />
                <span class="game-line">
                  <MarkTip v-if="gameOf(r).guessed" :label="t('ui.guessedWhy')">
                    <template #icon><DetectIcon /></template>
                    {{ t("home.guessed") }}
                  </MarkTip>
                  <select
                    :class="gameValue(r) ? 'picked' : 'ask'"
                    :value="gameValue(r)"
                    :aria-label="t('files.versionOf', { file: r.title })"
                    @change="pickGame(r, $event)"
                  >
                    <option v-if="!gameValue(r)" value="">
                      {{ t("home.pickVersion") }} ▾
                    </option>
                    <template v-for="g in games(r)" :key="g.region">
                      <option
                        v-for="o in g.options"
                        :key="o.value"
                        :value="o.value"
                      >
                        {{ o.text }}
                      </option>
                    </template>
                  </select>
                  <StaleTip
                    v-if="r.stale !== undefined"
                    :v="r.stale"
                    look="icon"
                  />
                </span>
              </span>
              <span v-else class="game"></span>
              <span v-if="r.openable && !picking" class="go" aria-hidden="true"
                >›</span
              >
            </div>
            <span v-if="r.action" class="act" :class="r.action">
              <IconButton
                :tone="r.action === 'delete' ? 'delete' : undefined"
                :label="actionLabel(r)"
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
                  <path
                    d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"
                  />
                </svg>
                <svg v-else viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M6 6l12 12M18 6 6 18" />
                </svg>
              </IconButton>
            </span>
          </li>
        </ul>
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
      <IconButton :label="t('home.later')" @click="emit('forget')">
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      </IconButton>
    </div>
  </div>
</template>

<style scoped>
.home {
  display: grid;
  gap: 36px;
}
.home > * {
  min-width: 0;
}
/* The one dashed box that is not an estimate: where a file can be dropped. Teal, so it reads as a place to drop. */
.drop {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 24px;
  padding: 28px 32px;
  border: 3px dashed color-mix(in srgb, var(--accent) 60%, var(--panel));
  border-radius: 16px;
  background: var(--panel);
}
.drop p {
  margin: 0;
  max-width: 60ch;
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
  display: flex;
  flex: 1 1 260px;
  flex-direction: column;
  gap: 6px;
  font-size: 14px;
}
.drop-title {
  font-size: 22px;
  font-weight: 700;
}
code {
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--raise);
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
.drop-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}
.drop-actions .btn {
  min-width: max-content;
  min-height: 48px;
  padding-inline: 24px;
  font-size: 16px;
}
.choose {
  position: relative;
  padding-inline: 24px;
  font-weight: 600;
}
.sample {
  min-height: 44px;
  padding: 6px 12px;
  border: 0;
  background: none;
  color: var(--accent);
  font: inherit;
  text-align: center;
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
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
/* A phone: the box stacks and centers; dragging a file is not a thing there. */
@media (width < 720px) {
  .drop {
    flex-direction: column;
    gap: 14px;
    padding: 32px 20px;
    text-align: center;
  }
  .drop-text {
    flex: none;
    align-items: center;
    gap: 14px;
  }
  .drop-title {
    font-size: 21px;
  }
  .lock {
    font-size: 14px;
  }
  .drag,
  .many {
    display: none;
  }
  .drop-actions {
    align-self: stretch;
  }
  .drop-actions .btn {
    box-sizing: border-box;
    justify-content: center;
    width: 100%;
    min-height: 52px;
    font-size: 17px;
  }
}
.lists,
.panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.note {
  margin: 0;
}
.tool {
  padding-inline: 14px;
  font-size: 14px;
}
.empty h2 {
  margin: 0 0 4px;
  font-size: 16px;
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
/* Two zones that never overlap: the left opens the report, the right holds its one action. */
.row {
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--hair);
}
.row:last-child {
  border-bottom: 0;
}
.zone {
  position: relative;
  display: grid;
  flex: 1 1 auto;
  grid-template-columns: 52px minmax(0, 1fr) minmax(120px, auto) 12px;
  grid-template-areas: "date main game go";
  align-items: center;
  column-gap: 14px;
  box-sizing: border-box;
  min-width: 0;
  min-height: 76px;
  padding: 12px 16px;
}
.picking .zone {
  grid-template-columns: 24px 52px minmax(0, 1fr) minmax(120px, auto);
  grid-template-areas: "check date main game";
}
.zone:has(.open:is(a, button, label)):hover {
  background: var(--raise);
}
.act {
  display: flex;
  flex: none;
  align-items: center;
  margin-block: 16px;
  padding-inline: 8px;
  border-inline-start: 1px solid var(--hair);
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
}
.date small {
  color: var(--muted);
  font-size: 12px;
}
.date b {
  font-size: 22px;
  line-height: 1.1;
}
.main {
  grid-area: main;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.open {
  align-self: flex-start;
  min-width: 0;
  max-width: 100%;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font-size: 16px;
  font-weight: 600;
  text-align: start;
  text-decoration: none;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.zone:hover :is(a, button).open {
  color: var(--accent);
  text-decoration: underline;
  text-underline-offset: 3px;
}
/* The title's target is its whole zone, never the action beside it. */
:is(a, button, label).open::after {
  content: "";
  position: absolute;
  inset: 0;
}
label.open {
  cursor: pointer;
}
.zone :is(select, input) {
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
.chip {
  padding: 1px 10px;
  border: 1px solid transparent;
  border-radius: 999px;
  background: var(--raise);
  color: var(--muted);
  font-size: 13px;
}
.chip.good {
  background: color-mix(in srgb, var(--good) 14%, var(--panel));
  color: var(--good);
}
.chip.bad {
  background: var(--badsoft);
  color: var(--bad);
}
.chip:is(.warn, .hold) {
  border-color: currentColor;
  background: var(--panel);
  color: var(--hold);
}
/* The zone's hover fill is the neutral chip's own, so the chip steps back to the panel. */
.zone:hover .chip:not(.good, .bad, .warn, .hold) {
  background: var(--panel);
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
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  color: var(--muted);
  font-size: 14px;
  white-space: nowrap;
}
/* The version, or the list to choose it, with the older-analysis mark centered beside it. */
.game-line {
  display: flex;
  align-items: center;
  gap: 4px;
}
/* The game still to choose: a red bordered button that opens the list. */
select.ask {
  min-height: var(--hit);
  padding: 0 12px;
  border: 1.5px solid var(--bad);
  border-radius: 10px;
  background: var(--panel);
  color: var(--bad);
  font-size: 14px;
  font-weight: 600;
  appearance: none;
  cursor: pointer;
}
select.ask.small {
  min-height: 0;
  padding: 0 8px;
  border-width: 1px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 400;
}
select.picked {
  min-height: 28px;
  padding: 2px 6px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font-size: 14px;
  cursor: pointer;
}
select.picked:hover,
select.picked:focus-visible {
  border-color: var(--line);
  background: var(--panel);
  color: var(--text);
}
select.picked.small {
  min-height: 0;
  padding: 0 4px;
  font-size: 13px;
}
.go {
  grid-area: go;
  justify-self: end;
  color: var(--muted);
  font-size: 22px;
}
.zone:hover .go {
  color: var(--accent);
}
.sub,
.edit {
  display: none;
}
@media (width < 720px) {
  .edit {
    display: inline-flex;
  }
  .pick {
    display: none;
  }
}
/* A phone: one link a row, "繁中 7.3・12 次" under the title and › at the end. Managing swaps › for delete. */
@container (max-width: 560px) {
  .zone {
    grid-template-columns: 44px minmax(0, 1fr) 12px;
    grid-template-areas: "date main go";
    column-gap: 14px;
    min-height: 72px;
    padding: 14px 16px;
  }
  .picking .zone {
    grid-template-columns: 24px 44px minmax(0, 1fr);
    grid-template-areas: "check date main";
  }
  .act {
    padding-inline: 4px;
  }
  .date b {
    font-size: 21px;
  }
  .open {
    font-size: 15px;
  }
  .chips,
  .game {
    display: none;
  }
  .sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    color: var(--muted);
    font-size: 13px;
  }
  .rows:not(.editing) .act:is(.delete, .dismiss) {
    display: none;
  }
}
.toast {
  position: fixed;
  inset-inline: 12px;
  bottom: 16px;
  z-index: 20;
  max-width: 560px;
  margin-inline: auto;
}
/* The note after choosing files looks like the undo offer, in the page above the list. */
.toast,
.notice {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 12px 12px 16px;
  border: var(--bw) solid var(--line);
  border-inline-start: 4px solid var(--accent);
  border-radius: var(--r);
  background: var(--panel);
  box-shadow: var(--shadow, 0 8px 24px rgb(0 0 0 / 0.18));
}
.toast p,
.notice p {
  flex: 1;
  margin: 0;
  font-size: 13px;
}
.toast strong {
  display: block;
  font-size: var(--fs-body);
}
.toast .btn,
.notice .view {
  min-height: var(--hit);
}
.notice {
  box-shadow: none;
}
.notice p {
  font-size: var(--fs-body);
}
.notice .view {
  display: inline-flex;
  align-items: center;
  margin-inline-start: 4px;
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}
.row.flash {
  animation: flash 2s ease-out;
}
@keyframes flash {
  0%,
  60% {
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
}
@media (prefers-reduced-motion: reduce) {
  .row.flash {
    animation: none;
    background: color-mix(in srgb, var(--accent) 16%, transparent);
  }
}
</style>
