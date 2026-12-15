<script setup lang="ts">
import { registerSW } from "virtual:pwa-register";
import {
  computed,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import type { Entry } from "./entry";
import { useFormat } from "./format";
import ImportView from "./ImportView.vue";
import InfoTip from "./InfoTip.vue";
import {
  LOCALE_KEY,
  type LocaleChoice,
  pickLocale,
  readLocale,
  setLocale,
  storeLocale,
} from "./i18n";
import ProgressRing from "./ProgressRing.vue";
import PullView from "./PullView.vue";
import type { WorkerMessage, WorkerRequest } from "./read-batch";
import { groupFiles } from "./report";
import SessionView from "./SessionView.vue";
import { NAMES_KEY, readNames, storeNames } from "./settings";
import TopBar from "./TopBar.vue";
import {
  applyScheme,
  localStore,
  readScheme,
  SCHEME_KEY,
  type Scheme,
} from "./theme";
import { listFights } from "./trends";

const { t, locale } = useI18n();
const { remaining } = useFormat();
const entries = shallowRef<readonly Entry[]>([]);
// Files dropped at the last pick because they were chosen before.
const duplicates = ref(0);
// Actor id to player number, carried from file to file so a player keeps one number.
let players: [number, number][] = [];
// The map of the latest partial report, which numbers it if reading stops before the file is done.
let partialPlayers: [number, number][] = [];
// The page shown: the file list, the overview of everything read, or one pull.
const view = ref<"files" | "session" | "pull">("files");
const selected = ref<string>();
// The member whose personal analysis is open; undefined shows the team overview.
const person = ref<number>();
// Character names instead of player numbers; on unless turned off, and the choice is kept.
const showNames = ref(readNames(localStore));
watch(showNames, (show) => storeNames(show, localStore));
const label = (player: number) => {
  if (showNames.value)
    for (const e of [...entries.value].reverse()) {
      const name = e.report?.names[player];
      if (name) return name;
    }
  return t("player", { n: player });
};
let worker: Worker | undefined;
// A newer version is downloaded and waits; the bar offers to switch to it.
const updateReady = ref(false);
const updateSW = registerSW({
  onNeedRefresh() {
    updateReady.value = true;
  },
});

const busy = computed(() =>
  entries.value.some((e) => e.state === "waiting" || e.state === "reading"),
);
// Bytes read over all chosen files, for the files button's ring.
const progress = computed(() => {
  const total = entries.value.reduce((sum, e) => sum + e.file.size, 0);
  const read = entries.value.reduce(
    (sum, e) =>
      sum + (e.state === "done" || e.state === "error" ? e.file.size : e.read),
    0,
  );
  return total ? read / total : 0;
});
const groups = computed(() => groupFiles(entries.value.map((e) => e.report)));
const fights = computed(() => listFights(groups.value));
// Windows without damage data (towns, fields) have no page of their own; the overview counts them.
const idle = computed(
  () =>
    groups.value.flatMap((g) => g.windows).filter((w) => w.status !== "summary")
      .length,
);
const current = computed(() =>
  groups.value.flatMap((g) => g.windows).find((w) => w.key === selected.value),
);
const fight = computed(() =>
  fights.value.find((f) =>
    f.pulls.some((p) => p.window.key === selected.value),
  ),
);
const fightName = (f: (typeof fights.value)[number]) =>
  [f.zone?.name || t("groups.unknownZone"), f.target]
    .filter(Boolean)
    .join(t("nameColon"));
const pullName = (p: NonNullable<typeof fight.value>["pulls"][number]) =>
  [
    t("session.pull", { n: p.number }),
    p.window.outcome === "clear"
      ? t("groups.clear")
      : p.window.outcome === "wipe"
        ? t("groups.wipeAt", { hp: remaining(p.remaining) })
        : "",
  ]
    .filter(Boolean)
    .join(" ");
// Choosing a fight opens its latest pull.
const fightKey = computed({
  get: () => fight.value?.pulls[0]?.window.key,
  set: (key) => {
    const chosen = fights.value.find((f) => f.pulls[0]?.window.key === key);
    const last = chosen?.pulls.at(-1);
    if (last) select(last.window.key);
  },
});
const select = (key: string) => {
  selected.value = key;
  view.value = "pull";
  scrollTo({ top: 0 });
};
const showReport = () => {
  view.value = fights.value.length > 1 ? "session" : "pull";
};
const home = () => {
  view.value = fights.value.length ? "session" : "files";
  person.value = undefined;
};

const patch = (index: number, change: Partial<Entry>) => {
  entries.value = entries.value.map((e, i) =>
    i === index ? Object.freeze({ ...e, ...change }) : e,
  );
};
function stop() {
  worker?.terminate();
  worker = undefined;
}
// Starts a worker for the waiting files; files added meanwhile wait for the next run.
function pump() {
  if (worker !== undefined) return;
  const batch = entries.value.flatMap((e, i) =>
    e.state === "waiting" ? [i] : [],
  );
  const first = batch[0];
  if (first === undefined) return;
  const own = new Worker(new URL("./report.worker.ts", import.meta.url), {
    type: "module",
  });
  worker = own;
  patch(first, { state: "reading" });
  own.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    if (worker !== own) return;
    const index = batch[data.file] as number;
    if (data.type === "progress") return patch(index, { read: data.bytes });
    if (data.type === "partial") {
      partialPlayers = data.players;
      patch(index, { header: data.header, report: data.report, partial: true });
      return selectFirst();
    }
    if (data.type === "error") {
      players = data.players;
      patch(index, { state: "error", failure: data.message });
    } else {
      players = data.players;
      patch(index, {
        state: "done",
        read: entries.value[index]?.file.size ?? 0,
        header: data.header,
        report: data.report,
        partial: false,
      });
      selectFirst();
    }
    const next = batch[data.file + 1];
    if (next !== undefined) return patch(next, { state: "reading" });
    stop();
    pump();
  };
  const request: WorkerRequest = {
    files: batch.map((i) => (entries.value[i] as Entry).file),
    players,
  };
  own.postMessage(request);
}
// Opens the first window with a summary, or the first window, when none is open yet.
function selectFirst() {
  if (selected.value !== undefined) return;
  const windows = groupFiles(entries.value.map((e) => e.report)).flatMap(
    (g) => g.windows,
  );
  selected.value = (
    windows.find((w) => w.status === "summary") ?? windows[0]
  )?.key;
}
// Adds files not chosen before (same name, size and time), in name order: ACT names files by date.
function open(list: FileList | null | undefined) {
  const known = new Set(
    entries.value.map(
      (e) => `${e.file.name}|${e.file.size}|${e.file.lastModified}`,
    ),
  );
  const picked = [...(list ?? [])];
  const fresh = picked.filter(
    (f) => !known.has(`${f.name}|${f.size}|${f.lastModified}`),
  );
  duplicates.value = picked.length - fresh.length;
  const added = fresh
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((file) =>
      Object.freeze({
        file,
        state: "waiting" as const,
        read: 0,
        header: undefined,
        report: undefined,
        partial: false,
        failure: undefined,
        region: "",
        version: "",
      }),
    );
  entries.value = [...entries.value, ...added];
  pump();
}
// Stops reading; files already read stay, and so do the windows already shown of the file being read.
function cancel() {
  stop();
  // A kept partial report numbers players by its own map; later files go on from it.
  if (entries.value.some((e) => e.state === "reading" && e.report))
    players = partialPlayers;
  entries.value = entries.value.flatMap((e) =>
    e.state === "done" || e.state === "error"
      ? [e]
      : e.state === "reading" && e.report
        ? [Object.freeze({ ...e, state: "done" as const })]
        : [],
  );
}
function clear() {
  stop();
  entries.value = [];
  duplicates.value = 0;
  players = [];
  partialPlayers = [];
  selected.value = undefined;
  person.value = undefined;
  view.value = "files";
}
// The whole page accepts a dropped file; the button covers keyboard and touch.
const drop = (event: DragEvent) => {
  event.preventDefault();
  open(event.dataTransfer?.files);
};
const allow = (event: DragEvent) => event.preventDefault();
// A chosen language or the browser's; switching keeps every selection. Only a choice is stored.
const language = ref<LocaleChoice>(readLocale(localStore));
const browserLocale = ref(pickLocale(navigator.languages));
const onLanguages = () => {
  browserLocale.value = pickLocale(navigator.languages);
};
watch([language, browserLocale], ([choice, browser]) => {
  storeLocale(choice, localStore);
  void setLocale(choice === "auto" ? browser : choice);
});
// Light, dark or the OS setting; only the page's colors change, so selections stay.
const scheme = ref<Scheme>(readScheme(localStore));
const darkQuery = matchMedia("(prefers-color-scheme: dark)");
const systemDark = ref(darkQuery.matches);
const onSystem = () => {
  systemDark.value = darkQuery.matches;
};
const onStorage = (event: StorageEvent) => {
  if (event.key === SCHEME_KEY || event.key === null)
    scheme.value = readScheme(localStore);
  if (event.key === LOCALE_KEY || event.key === null)
    language.value = readLocale(localStore);
  if (event.key === NAMES_KEY || event.key === null)
    showNames.value = readNames(localStore);
};
watch(scheme, (value) => {
  const meta = document.querySelector<HTMLMetaElement>(
    'meta[name="color-scheme"]',
  );
  if (meta) applyScheme(value, meta, document.documentElement, localStore);
});
onMounted(() => {
  addEventListener("dragover", allow);
  addEventListener("drop", drop);
  addEventListener("storage", onStorage);
  addEventListener("languagechange", onLanguages);
  darkQuery.addEventListener("change", onSystem);
});
onBeforeUnmount(() => {
  stop();
  removeEventListener("dragover", allow);
  removeEventListener("drop", drop);
  removeEventListener("storage", onStorage);
  removeEventListener("languagechange", onLanguages);

  darkQuery.removeEventListener("change", onSystem);
});
</script>

<template>
  <TopBar
    v-model:scheme="scheme"
    v-model:language="language"
    v-model:show-names="showNames"
    :browser-locale="browserLocale"
    :system-dark="systemDark"
    :home="fights.length > 0"
    @home="home"
  >
    <nav
      v-if="view === 'pull' && fight"
      class="context"
      :aria-label="t('nav.label')"
    >
      <select v-model="fightKey" :aria-label="t('nav.fight')">
        <option
          v-for="f in fights"
          :key="f.pulls[0]?.window.key"
          :value="f.pulls[0]?.window.key"
        >
          {{ fightName(f) }}
        </option>
      </select>
      <select
        :value="selected"
        :aria-label="t('nav.pull')"
        @change="select(($event.target as HTMLSelectElement).value)"
      >
        <option
          v-for="p in fight.pulls"
          :key="p.window.key"
          :value="p.window.key"
        >
          {{ pullName(p) }}
        </option>
      </select>
      <select
        v-if="person !== undefined && current"
        v-model="person"
        :aria-label="t('nav.player')"
      >
        <option v-for="r in current.rows" :key="r.player" :value="r.player">
          {{ label(r.player) }}
        </option>
      </select>
    </nav>
    <button
      v-if="entries.length > 0"
      type="button"
      class="files-button"
      :aria-current="view === 'files' ? 'page' : undefined"
      @click="view = 'files'"
    >
      <ProgressRing
        v-if="busy"
        :value="progress"
        :label="t('nav.reading')"
        :size="20"
        :thickness="3"
      />
      {{ t("nav.files", { n: entries.length }, entries.length) }}
    </button>
  </TopBar>
  <main>
    <div v-if="updateReady" class="update" role="status">
      {{ t("update.ready") }}
      <button type="button" @click="updateSW(true)">
        {{ t("update.reload") }}
      </button>
      <button type="button" @click="updateReady = false">
        {{ t("update.later") }}
      </button>
    </div>
    <ImportView
      v-if="view === 'files' || fights.length === 0"
      :entries="entries"
      :busy="busy"
      :duplicates="duplicates"
      :windows="fights.length"
      @open="open"
      @patch="patch"
      @cancel="cancel"
      @clear="clear"
      @report="showReport"
    />
    <SessionView
      v-else-if="view === 'session'"
      :fights="fights"
      :idle="idle"
      :label="label"
      @select="select"
    />
    <template v-else-if="current">
      <PullView
        v-if="current.status === 'summary'"
        v-model:person="person"
        :window="current"
        :fight="fight"
        :label="label"
        @select="select"
      />
      <p v-else-if="current.status === 'no-skill-data'">
        {{ t("noSkillData") }}
      </p>
      <p v-else>{{ t("invalid") }}</p>
    </template>
  </main>
  <footer>
    <p v-if="locale !== 'zh-TW'">{{ t("footer.draft") }}</p>
    <p>
      <span class="about">
        {{ t("footer.about") }}
        <InfoTip :label="t('footer.about')">
          {{ t("footer.method") }}
        </InfoTip>
      </span>
      {{ t("footer.icons") }} {{ t("footer.names") }}
    </p>
    <p lang="en">
      Job and action icons and action data via XIVAPI. FINAL FANTASY is a
      registered trademark of Square Enix Holdings Co., Ltd. © SQUARE ENIX
    </p>
  </footer>
</template>

<style scoped>
main {
  max-width: 1200px;
  margin: auto;
  padding: 24px clamp(12px, 3vw, 28px) 40px;
}
.context {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.context select {
  max-width: 16em;
  padding: 4px 8px;
  border: 1px solid transparent;
  background: none;
  font-weight: 600;
}
.context select:hover {
  border-color: var(--line);
  background: var(--raise);
}
.files-button {
  gap: 8px;
  min-height: 32px;
  font-size: 13px;
}
.files-button[aria-current="page"] {
  border-color: var(--accent);
  color: var(--accent);
}
.update {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
  padding: 8px 12px;
  border: 1px solid var(--accent);
  border-radius: 8px;
  font-size: 14px;
}
footer {
  max-width: 1200px;
  margin: auto;
  padding: 0 clamp(12px, 3vw, 28px) 32px;
  color: var(--muted);
  font-size: 12px;
}
.about {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  margin-inline-end: 8px;
}
</style>
