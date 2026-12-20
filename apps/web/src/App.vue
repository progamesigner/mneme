<script setup lang="ts">
import { registerSW } from "virtual:pwa-register";
import type { RetentionDays } from "@review/api/protocol";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  provide,
  ref,
  shallowRef,
  watch,
} from "vue";
import { useI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import { addFiles, type Entry, fileKey, type Kept } from "./entry";
import { SHOW_NAMES, TIME_OF_DAY, useFormat } from "./format";
import HomeView from "./HomeView.vue";
import {
  LOCALE_KEY,
  type LocaleChoice,
  pickLocale,
  readLocale,
  setLocale,
  storeLocale,
} from "./i18n";
import { keepAnchorOnResize } from "./keep-anchor";
import MyShares from "./MyShares.vue";
import { fightMemberNumbers } from "./members";
import { openShares, useMyShares } from "./my-shares";
import { createNav, type Place, samePlace } from "./nav";
import PullView from "./PullView.vue";
import type { WorkerMessage, WorkerRequest } from "./read-batch";
import { type ActorReport, groupFiles, numberReport } from "./report";
import type { SliceScope } from "./report-slice";
import SessionView from "./SessionView.vue";
import ShareDialog, {
  type ShareBlock,
  type ShareChoice,
  type ShareResult,
} from "./ShareDialog.vue";
import ShareHome, { type ViewerState } from "./ShareHome.vue";
import { addSample, overviewFile, sampleFile } from "./sample";
import { freshness, headOf, openSaved } from "./saved";
import { entryOf, useSaved } from "./saved-state";
import { NAMES_KEY, readNames, storeNames } from "./settings";
import { deleteShare } from "./share-api";
import {
  afterPaint,
  createShare,
  firstPullOf,
  openShare,
  shareEntry,
  shareLink,
  shareLocation,
} from "./share-flow";
import { STALE, staleNotice } from "./stale";
import TopBar from "./TopBar.vue";
import {
  applyScheme,
  localStore,
  readScheme,
  SCHEME_KEY,
  type Scheme,
} from "./theme";
import { type FightTrend, listFights } from "./trends";
import BrandMark from "./ui/BrandMark.vue";
import ProgressRing from "./ui/ProgressRing.vue";
import { APP_VERSION } from "./version";
import { markLost, SILENCE_MS, watchdog } from "./worker-watch";

const { t } = useI18n();
const { remaining } = useFormat();
type Fight = FightTrend<import("./report").FileWindow>;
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
// The death whose recap sheet is open on the pull page.
const death = ref<number>();
// Character names instead of player numbers; on unless turned off, and the choice is kept.
const showNames = ref(readNames(localStore));
watch(showNames, (show) => storeNames(show, localStore));
provide(SHOW_NAMES, () => showNames.value);
// A player by character name, or by number 1..n within the fight (tanks, healers, damage) when names are off.
const nameOf = (player: number) => {
  for (const e of [...entries.value].reverse()) {
    const name = e.report?.names[player];
    if (name) return name;
  }
  return undefined;
};
const numbers = new WeakMap<Fight, ReadonlyMap<number, number>>();
const labelIn = (fight: Fight | undefined) => (player: number) => {
  const name = showNames.value ? nameOf(player) : undefined;
  if (name) return name;
  if (!fight) return t("player", { n: player });
  let map = numbers.get(fight);
  if (!map) {
    map = fightMemberNumbers(
      fight.pulls.map((p) => p.window.rows),
      entries.value[fight.pulls[0]?.window.file ?? -1]?.report?.fightNumbers,
    );
    numbers.set(fight, map);
  }
  return t("player", { n: map.get(player) ?? player });
};
let worker: Worker | undefined;
// A share link (/s/<id>#<key>) opens one shared report, read-only; every other address is the page for your own logs.
const link = shareLocation(location);
const viewing = link !== undefined;
const linkOpened = link ? shareLink(location.origin, link.id, link.key) : "";
const viewer = shallowRef<ViewerState>({ status: "loading" });
// A share without names keeps each pull's date and not its time of day.
provide(
  TIME_OF_DAY,
  () => !(viewer.value.status === "ready" && !viewer.value.share.payload.names),
);
async function openLink() {
  if (!link) return;
  viewer.value = { status: "loading" };
  const opened = await openShare(link.id, link.key);
  if (!opened.ok) {
    viewer.value = { status: "error", problem: opened.problem };
    return;
  }
  const { ok: _, ...share } = opened;
  viewer.value = { status: "ready", share };
  entries.value = [shareEntry(share.payload)];
  selectFirst();
}
// A shared pull opens on its pull page, a shared file on its overview.
const viewShared = () => {
  const ready =
    viewer.value.status === "ready" ? viewer.value.share : undefined;
  if (ready?.payload.scope.kind === "window" && selected.value)
    select(selected.value);
  else showReport();
};
// The shares made in this browser; a page opened from a share link neither makes nor lists them.
const myShares = viewing
  ? undefined
  : useMyShares(
      () =>
        openShares(typeof indexedDB === "undefined" ? undefined : indexedDB),
      { deleteShare },
    );
const shareDialog = ref<InstanceType<typeof ShareDialog>>();
// A new version is downloaded and waits; the bar offers to switch to it.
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
const fights = computed(() =>
  listFights(
    groups.value,
    viewer.value.status === "ready"
      ? firstPullOf(viewer.value.share.payload)
      : 1,
  ),
);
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
// The session overview narrowed to one file, from that file's button on the home page.
const fileFilter = ref<number>();
const label = computed(() => labelIn(fight.value));
const fightName = (f: (typeof fights.value)[number]) =>
  [f.zone?.name || t("groups.unknownZone"), f.target]
    .filter(Boolean)
    .join(t("nameColon"));
// A file's analysis version when a saved report from an earlier version computed it.
const staleOf = (file: number) => entries.value[file]?.stale;
provide(STALE, staleOf);
// What the page shows was computed by an older analysis version: the pull shown, or some pull in the overview.
const staleShown = computed(() =>
  staleNotice(
    entries.value.map((e) => e.stale),
    view.value === "pull"
      ? { view: "pull", file: current.value?.file }
      : view.value === "session"
        ? { view: "session", file: fileFilter.value }
        : { view: "files" },
  ),
);
// On wide screens the bar stays at the top, so the warning sticks just below it.
const barHeight = ref(0);
let barObserver: ResizeObserver | undefined;
const pullName = (p: NonNullable<typeof fight.value>["pulls"][number]) =>
  [
    t("session.pull", { n: p.number }),
    staleOf(p.window.file) === undefined
      ? ""
      : t("stale.mark", { v: staleOf(p.window.file) }),
    p.window.outcome === "clear"
      ? t("groups.clear")
      : p.window.outcome === "wipe"
        ? t("groups.wipeAt", { hp: remaining(p.remaining) })
        : "",
  ]
    .filter(Boolean)
    .join(" ");
// What the share button offers: the pull on screen, and the whole file it comes from, or on the overview each file
// shown. Only a file read to the end can be shared.
const finished = (file: number) => {
  const e = entries.value[file];
  return (e?.state === "done" && !e.partial && e.report) || undefined;
};
type Choice = ShareChoice & {
  file: number;
  scope: SliceScope;
  pullNumber?: number;
};
// The logs in the share button's reach that it cannot offer, and why.
const shareBlocked = computed(() => {
  const w = current.value;
  const only =
    view.value === "pull" && w !== undefined ? w.file : fileFilter.value;
  const out: ShareBlock[] = [];
  entries.value.forEach((e, i) => {
    if (only !== undefined && only !== i) return;
    if (e.state === "waiting" || e.state === "reading")
      out.push({ file: e.file.name, reason: "reading" });
    else if (e.state === "error" || e.partial)
      out.push({ file: e.file.name, reason: "incomplete" });
  });
  return out;
});
const shareChoices = computed(() => {
  const out: Choice[] = [];
  const w = current.value;
  const onPull = view.value === "pull" && w !== undefined;
  if (onPull && w.status === "summary" && finished(w.file) && fight.value) {
    const n = fight.value.pulls.find((p) => p.window.key === w.key)?.number;
    out.push({
      id: "pull",
      kind: "window",
      label: [fightName(fight.value), t("session.pull", { n })].join(
        t("partSep"),
      ),
      file: w.file,
      scope: { kind: "window", windowId: w.windowId },
      ...(n === undefined ? {} : { pullNumber: n }),
    });
  }
  entries.value.forEach((e, i) => {
    const only = onPull ? w.file : fileFilter.value;
    if (only !== undefined && only !== i) return;
    if (!finished(i)?.windows.some((x) => x.status === "summary")) return;
    out.push({
      id: `file-${i}`,
      kind: "file",
      label: e.file.name,
      file: i,
      scope: { kind: "file" },
    });
  });
  return out;
});
async function makeShare(
  id: string,
  names: boolean,
  retention: RetentionDays,
): Promise<ShareResult> {
  const choice = shareChoices.value.find((c) => c.id === id);
  const entry = choice && entries.value[choice.file];
  if (!choice || !entry?.report || !myShares)
    return { ok: false, problem: "failed" };
  const made = await createShare(
    {
      report: entry.report,
      scope: choice.scope,
      names,
      retention,
      analysisVersion: entry.stale ?? ANALYSIS_VERSION,
      ...(choice.pullNumber === undefined
        ? {}
        : { pullNumber: choice.pullNumber }),
      label: choice.label,
      origin: location.origin,
    },
    { paint: afterPaint },
  );
  if (!made.ok) return made;
  return { ...made, kept: await myShares.add(made.share) };
}
const removeShare = (id: string) =>
  myShares ? myShares.remove(id) : Promise.resolve("storage" as const);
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
const showReport = (file?: number) => {
  fileFilter.value = file;
  view.value = "session";
  scrollTo({ top: 0 });
};
const home = () => {
  view.value = "files";
  person.value = undefined;
  death.value = undefined;
  scrollTo({ top: 0 });
};

const patch = (index: number, change: Partial<Entry>) => {
  entries.value = entries.value.map((e, i) =>
    i === index ? Object.freeze({ ...e, ...change }) : e,
  );
};
// Finished reports kept in this browser. A failed save only changes the file's note; reading goes on.
const saved = useSaved((closed, blocked) =>
  openSaved(
    typeof indexedDB === "undefined" ? undefined : indexedDB,
    closed,
    blocked,
  ),
);
// Why the last saved report could not be opened, shown beside the saved list.
const savedProblem = ref<"failed">();
// Found by file, not position: Clear or Stop may change the list while a save runs.
const markKept = (key: string, kept: Kept | undefined) => {
  const index = entries.value.findIndex((e) => fileKey(e.file) === key);
  if (index >= 0) patch(index, { kept });
};
async function keep(index: number, actors: ActorReport | undefined) {
  const entry = entries.value[index];
  if (!entry?.report || !actors || !(entry.file instanceof Blob)) return;
  const key = fileKey(entry.file);
  patch(index, { kept: "saving" });
  markKept(key, await saved.keep(entry, actors, headOf(entry.file)));
}
// Region and version changes follow the file into its saved report.
const change = (index: number, change: Partial<Entry>) => {
  patch(index, change);
  const entry = entries.value[index];
  if (entry?.kept === "saved")
    void saved.update(fileKey(entry.file), {
      region: entry.region,
      version: entry.version,
    });
};
// A report deleted here or in another tab is no longer marked as saved on the file list, and a problem
// opening one no longer applies.
watch(saved.list, (list) => {
  savedProblem.value = undefined;
  const ids = new Set(list.map((m) => m.id));
  if (
    entries.value.some((e) => e.kept === "saved" && !ids.has(fileKey(e.file)))
  )
    entries.value = entries.value.map((e) =>
      e.kept === "saved" && !ids.has(fileKey(e.file))
        ? Object.freeze({ ...e, kept: undefined })
        : e,
    );
});
// Opens a saved report after the open files, numbered as if its log were read next. A report from an earlier
// analysis version opens with a warning; one from a newer version, or in a shape this page does not know, does not.
async function openKept(id: string) {
  savedProblem.value = undefined;
  const meta = saved.list.value.find((m) => m.id === id);
  const fresh = meta && freshness(meta);
  if (!meta || busy.value || (fresh !== "current" && fresh !== "older")) return;
  if (entries.value.some((e) => fileKey(e.file) === id)) {
    duplicates.value = 1;
    return;
  }
  const body = await saved.load(id);
  if (!body || typeof body === "string") {
    savedProblem.value = "failed";
    return;
  }
  // Reading may have started while the report loaded; its player numbers are then not final.
  if (busy.value) return;
  const map = new Map(players);
  let report: ReturnType<typeof numberReport>;
  try {
    report = numberReport(body.actors, map);
  } catch {
    savedProblem.value = "failed";
    return;
  }
  players = [...map];
  duplicates.value = 0;
  entries.value = [...entries.value, entryOf(meta, report)];
  selectFirst();
}
let dog: ReturnType<typeof watchdog> | undefined;
function stop() {
  dog?.stop();
  dog = undefined;
  worker?.terminate();
  worker = undefined;
}
// The worker died, failed to send, or went silent: the file being read fails, the rest goes on in a new one.
function lost() {
  if (entries.value.some((e) => e.state === "reading" && e.report))
    players = partialPlayers;
  entries.value = markLost(entries.value, "lost");
  stop();
  pump();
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
  dog = watchdog(SILENCE_MS, lost);
  const died = (event: Event) => {
    event.preventDefault();
    if (worker === own) lost();
  };
  own.addEventListener("error", died);
  own.addEventListener("messageerror", died);
  own.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
    if (worker !== own) return;
    dog?.kick();
    const index = batch[data.file] as number;
    if (data.type === "progress") return patch(index, { read: data.bytes });
    if (data.type === "partial") {
      partialPlayers = data.players;
      patch(index, { header: data.header, report: data.report, partial: true });
      return selectFirst();
    }
    if (data.type === "error") {
      players = data.players;
      patch(index, {
        state: "error",
        failure: data.message,
        failureKind: data.memory ? "memory" : undefined,
      });
    } else {
      players = data.players;
      patch(index, {
        state: "done",
        read: entries.value[index]?.file.size ?? 0,
        header: data.header,
        report: data.report,
        partial: false,
      });
      // The sample is made-up data: it opens on its overview and is not saved.
      if (entries.value[index]?.sample)
        showReport(overviewFile(entries.value, index));
      else void keep(index, data.actors);
      selectFirst();
    }
    const next = batch[data.file + 1];
    if (next !== undefined) return patch(next, { state: "reading" });
    stop();
    pump();
  };
  const request: WorkerRequest = {
    // Only picked logs wait to be read; a saved report is added already done.
    files: batch.map((i) => (entries.value[i] as Entry).file as File),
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
function open(list: FileList | null | undefined) {
  const next = addFiles(entries.value, [...(list ?? [])]);
  duplicates.value = next.duplicates;
  entries.value = next.entries;
  pump();
}
// The sample is read like a chosen log; when it is on the list already, its overview opens.
async function openSample() {
  const at = entries.value.findIndex((e) => e.sample);
  if (at >= 0) {
    if (entries.value[at]?.state === "done")
      showReport(overviewFile(entries.value, at));
    return;
  }
  const file = await sampleFile();
  duplicates.value = 0;
  entries.value = addSample(entries.value, file);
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
  savedProblem.value = undefined;
  entries.value = [];
  duplicates.value = 0;
  players = [];
  partialPlayers = [];
  selected.value = undefined;
  person.value = undefined;
  death.value = undefined;
  fileFilter.value = undefined;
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
// Back and Forward move between the places of this page.
const place = computed<Place>(() =>
  view.value === "pull"
    ? {
        view: "pull",
        selected: selected.value,
        person: person.value,
        death: death.value,
      }
    : view.value === "session"
      ? { view: "session", file: fileFilter.value }
      : { view: "files" },
);
const nav = createNav(history, () => place.value);
// Scroll and focus are read before the change renders (pre flush), so they belong to the place left.
watch(place, () =>
  nav.record(Math.round(scrollY), document.activeElement?.id || undefined),
);
const exists = (key: string | undefined) =>
  key !== undefined &&
  groups.value.some((g) => g.windows.some((w) => w.key === key));
const onPop = async (event: PopStateEvent) => {
  const entry = nav.restore(event.state);
  if (!entry) return;
  const p = entry.place;
  // A window from before Clear or a reload is gone; the file list stands in for it.
  const shown =
    p.view === "pull" && !exists(p.selected) ? { view: "files" as const } : p;
  view.value = shown.view;
  if (shown.view === "pull") selected.value = shown.selected;
  if (shown.view === "session") fileFilter.value = shown.file;
  person.value = shown.person;
  death.value = shown.death;
  await nextTick();
  if (!samePlace(place.value, p)) nav.sync();
  await nextTick();
  scrollTo({ top: entry.scroll });
  const target =
    (entry.focus && document.getElementById(entry.focus)) ||
    document.querySelector<HTMLElement>("main");
  target?.focus({ preventScroll: true });
};
let releaseAnchor = () => {};
if (viewing) void openLink();
onMounted(() => {
  releaseAnchor = keepAnchorOnResize();
  const bar = document.querySelector<HTMLElement>("header.bar");
  if (bar && typeof ResizeObserver === "function") {
    barObserver = new ResizeObserver(() => {
      barHeight.value = bar.offsetHeight;
    });
    barObserver.observe(bar);
  }
  addEventListener("popstate", onPop);
  if (!viewing) {
    addEventListener("dragover", allow);
    addEventListener("drop", drop);
  }
  addEventListener("storage", onStorage);
  addEventListener("languagechange", onLanguages);
  darkQuery.addEventListener("change", onSystem);
});
onBeforeUnmount(() => {
  stop();
  barObserver?.disconnect();
  saved.dispose();
  myShares?.dispose();
  releaseAnchor();
  removeEventListener("popstate", onPop);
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
    :home="view !== 'files'"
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
      <span class="sep" aria-hidden="true">/</span>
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
      <template v-if="person !== undefined && current">
        <span class="sep" aria-hidden="true">/</span>
        <select v-model="person" :aria-label="t('nav.player')">
          <option v-for="r in current.rows" :key="r.player" :value="r.player">
            {{ label(r.player) }}
          </option>
        </select>
      </template>
    </nav>
    <template #end>
      <button
        v-if="
          !viewing &&
          view !== 'files' &&
          (shareChoices.length > 0 || shareBlocked.length > 0)
        "
        type="button"
        class="btn small"
        @click="shareDialog?.open()"
      >
        {{ t("share.button") }}
      </button>
      <button
        v-if="viewing && view !== 'files'"
        type="button"
        class="btn small"
        @click="home"
      >
        {{ t("viewer.about") }}
      </button>
      <button
        v-else-if="entries.length > 0 && view !== 'files'"
        type="button"
        class="btn small"
        @click="home"
      >
        <ProgressRing
          v-if="busy"
          :value="progress"
          :label="t('nav.reading')"
          :size="18"
        />
        {{ t("nav.files") }}
        <span v-if="busy" class="muted">{{
          t("nav.readingShare", { p: Math.floor(progress * 100) })
        }}</span>
      </button>
    </template>
  </TopBar>
  <div v-if="updateReady" class="update" role="status">
    {{ t("update.ready") }}
    <button type="button" class="btn small primary" @click="updateSW(true)">
      {{ t("update.reload") }}
    </button>
    <button type="button" class="btn small" @click="updateReady = false">
      {{ t("update.later") }}
    </button>
  </div>
  <p
    v-if="staleShown"
    class="stale"
    role="status"
    :style="{ '--bar-h': `${barHeight}px` }"
  >
    {{
      staleShown.kind === "banner"
        ? t(viewing ? "stale.shared" : "stale.banner", {
            v: staleShown.v,
            now: ANALYSIS_VERSION,
          })
        : t("stale.mixed", { now: ANALYSIS_VERSION })
    }}
  </p>
  <main :class="view" tabindex="-1">
    <ShareHome
      v-if="viewing && (view === 'files' || fights.length === 0)"
      :state="viewer"
      :link="linkOpened"
      @view="viewShared"
      @retry="openLink"
    />
    <HomeView
      v-else-if="view === 'files' || fights.length === 0"
      :entries="entries"
      :busy="busy"
      :duplicates="duplicates"
      :windows="fights.length"
      :saved="saved.list.value"
      :saved-status="saved.status.value"
      :saved-problem="savedProblem"
      @open="open"
      @patch="change"
      @open-saved="openKept"
      @delete-saved="saved.remove"
      @delete-all-saved="saved.clear"
      @cancel="cancel"
      @clear="clear"
      @report="showReport"
      @sample="openSample"
    >
      <template v-if="myShares" #shares>
        <MyShares
          :shares="myShares.list.value"
          :status="myShares.status.value"
          :expired="myShares.expired"
          :remove="myShares.remove"
          :clear="myShares.clear"
        />
      </template>
    </HomeView>
    <SessionView
      v-else-if="view === 'session'"
      v-model:file="fileFilter"
      :fights="fights"
      :files="entries.map((e) => e.file.name)"
      :idle="idle"
      :label-in="labelIn"
      @select="select"
    />
    <template v-else-if="current">
      <PullView
        v-if="current.status === 'summary'"
        v-model:person="person"
        v-model:death="death"
        :window="current"
        :fight="fight"
        :fights="fights"
        :label="label"
        @select="select"
        @overview="view = 'session'"
      />
      <p v-else-if="current.status === 'no-skill-data'" class="note">
        {{ t("noSkillData") }}
      </p>
      <p v-else class="note">{{ t("invalid") }}</p>
    </template>
  </main>
  <ShareDialog
    v-if="myShares"
    ref="shareDialog"
    :choices="shareChoices"
    :blocked="shareBlocked"
    :share="makeShare"
    :remove="removeShare"
  />
  <footer class="foot">
    <p class="line">
      <BrandMark />
      <span>{{ t("footer.privacy") }}</span>
      <span
        >{{ t("footer.sources") }}
        <a href="https://xivapi.com/" rel="noreferrer">XIVAPI</a>・<a
          href="https://github.com/OverlayPlugin/cactbot"
          rel="noreferrer"
          >cactbot</a
        >・<a href="https://github.com/xivanalysis/xivanalysis" rel="noreferrer"
          >xivanalysis</a
        ></span
      >
      <span lang="en" class="version">{{ APP_VERSION }}</span>
    </p>
    <p lang="en" class="legal">
      FINAL FANTASY is a registered trademark of Square Enix Holdings Co., Ltd.
      © SQUARE ENIX
    </p>
  </footer>
</template>

<style scoped>
main {
  box-sizing: border-box;
  max-width: 1200px;
  margin: auto;
  padding: 24px clamp(12px, 3vw, 24px) 48px;
  /* Focus lands on main after Back when the control used before is gone; it is a start point, not a control. */
  &:focus {
    outline: none;
  }
}
main.pull {
  max-width: 1440px;
}
main.files {
  max-width: 1040px;
  padding-top: 0;
}
.context {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 2px;
  min-width: 0;
}
.context select {
  max-width: 16em;
  min-height: 36px;
  padding: 0 8px;
  border: 1px solid transparent;
  background: none;
  font-size: 14px;
  font-weight: 600;
}
.context select:hover {
  border-color: var(--line);
  background: var(--raise);
}
.sep {
  color: var(--line);
}
/* Stays in view while scrolling: below the bar where the bar stays, at the top where the bar scrolls away. */
.stale {
  position: sticky;
  top: 0;
  z-index: 9;
  margin: 0;
  padding: 8px clamp(12px, 3vw, 24px);
  background: var(--soft);
  border-bottom: 2px solid var(--warn);
  font-size: 13px;
  text-align: center;
}
@media (width >= 720px) and (height >= 500px) {
  .stale {
    top: var(--bar-h);
  }
}
.update {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 8px 12px;
  background: var(--soft);
  border-bottom: 1px solid var(--accent);
}
.foot {
  display: grid;
  gap: 6px;
  max-width: 1200px;
  margin: auto;
  padding: 20px clamp(12px, 3vw, 24px) 32px;
  border-top: 1px solid var(--hair);
  color: var(--muted);
  font-size: 12px;
}
.foot p {
  margin: 0;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 16px;
}
.line :deep(.mark) {
  font-size: 13px;
}
.foot a {
  color: inherit;
  text-underline-offset: 3px;
}
.foot a:hover {
  color: var(--accent);
}
.legal {
  opacity: 0.8;
}
</style>
