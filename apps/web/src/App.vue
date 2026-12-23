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
import AboutSheet, { type AboutTopic } from "./AboutSheet.vue";
import { ANALYSIS_VERSION } from "./analysis-version";
import { gameOf } from "./detect";
import {
  addFiles,
  type Entry,
  fileKey,
  type Kept,
  openSavedIn,
  settled,
} from "./entry";
import FightsView from "./FightsView.vue";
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
import MySharesTools from "./MySharesTools.vue";
import { fightMemberNumbers } from "./members";
import { openShares, useMyShares } from "./my-shares";
import { createNav, type Place, restoredFocus, samePlace } from "./nav";
import PullView from "./PullView.vue";
import { reportAt, rulesFor } from "./patch";
import type { WorkerMessage, WorkerRequest } from "./read-batch";
import {
  type ActorReport,
  type FileWindow,
  groupFiles,
  numberReport,
} from "./report";
import type { SliceScope } from "./report-slice";
import { isRef, parseRoute, type Route, routePath, SAMPLE_REF } from "./route";
import SettingsSheet from "./SettingsSheet.vue";
import ShareBanner from "./ShareBanner.vue";
import ShareDialog, {
  type ShareBlock,
  type ShareChoice,
  type ShareResult,
} from "./ShareDialog.vue";
import ShareHome, { type ViewerState } from "./ShareHome.vue";
import { addSample, sampleFile } from "./sample";
import {
  freshness,
  headOf,
  openSaved,
  type SavedBody,
  type SavedMeta,
} from "./saved";
import { entryOf, summarize, useSaved } from "./saved-state";
import { NAMES_KEY, readNames, storeNames } from "./settings";
import { deleteShare } from "./share-api";
import {
  afterPaint,
  createShare,
  firstPullOf,
  openShare,
  preparedShares,
  prepareShare,
  type SharePlace,
  shareEntry,
  shareLocation,
  sharePlacePath,
} from "./share-flow";
import { sharePreview } from "./share-preview";
import { PICK_LOGS, STALE, staleNotice } from "./stale";
import { supportOf } from "./support";
import TopBar from "./TopBar.vue";
import {
  applyScheme,
  localStore,
  readScheme,
  SCHEME_KEY,
  type Scheme,
} from "./theme";
import {
  type FightTrend,
  fightName as fightNameIn,
  listFights,
} from "./trends";
import LinkActions from "./ui/LinkActions.vue";
import SendButton from "./ui/SendButton.vue";
import StatusCard from "./ui/StatusCard.vue";
import { APP_VERSION } from "./version";
import { markLost, SILENCE_MS, watchdog } from "./worker-watch";

const { t } = useI18n();
// Read before the history setup rewrites the address without it.
const startHash = location.hash;
const { list, startDay, startDays } = useFormat();
type Fight = FightTrend<FileWindow>;
const entries = shallowRef<readonly Entry[]>([]);
const keyOf = (e: Entry) => fileKey(e.file);
// The note after choosing files: logs already listed, or logs read again with the latest analysis once done.
const notice = shallowRef<{
  kind: "duplicate" | "updated";
  keys: readonly string[];
}>();
// Logs of the last pick being read again because their report came from an older analysis, and those done.
let updating: readonly string[] = [];
let updated: readonly string[] = [];
// Actor id to player number, carried from file to file so a player keeps one number.
let players: [number, number][] = [];
// The map of the latest partial report, which numbers it if reading stops before the file is done.
let partialPlayers: [number, number][] = [];
// The page shown: home, the fights of the files in scope, or one pull of them.
const view = ref<Place["view"]>("home");
const scope = shallowRef<readonly string[]>([]);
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
const membersOf = (fight: Fight) => {
  let map = numbers.get(fight);
  if (!map) {
    map = fightMemberNumbers(
      fight.pulls.map((p) => p.window.rows),
      entries.value[fight.pulls[0]?.window.file ?? -1]?.report?.fightNumbers,
    );
    numbers.set(fight, map);
  }
  return map;
};
const labelIn = (fight: Fight | undefined) => (player: number) => {
  const name = showNames.value ? nameOf(player) : undefined;
  if (name) return name;
  return t("player", { n: (fight && membersOf(fight).get(player)) ?? player });
};
let worker: Worker | undefined;
// A share link (/s/<id>#<key>) opens one shared report, read-only; every other address is the page for your own logs.
const link = shareLocation(location);
const viewing = link !== undefined;
const viewer = shallowRef<ViewerState>({ status: "loading" });
// A share without names keeps each pull's date and not its time of day.
provide(
  TIME_OF_DAY,
  () => !(viewer.value.status === "ready" && !viewer.value.share.payload.names),
);
async function openLink() {
  if (!link) return;
  resolving.value = true;
  viewer.value = { status: "loading" };
  const result = await openShare(link.id, link.key);
  if (!result.ok) {
    viewer.value = { status: "error", problem: result.problem };
    resolving.value = false;
    return;
  }
  const { ok: _, ...share } = result;
  viewer.value = { status: "ready", share };
  const entry = shareEntry(share.payload);
  entries.value = [entry];
  scope.value = [keyOf(entry)];
  const windows = groups.value.flatMap((g) => g.windows);
  selected.value = (
    windows.find((w) => w.status === "summary") ?? windows[0]
  )?.key;
  await showShared(link.at);
}
// A place in the share, else the share's own first page: the pull, or the fights of a whole log.
async function showShared(at: SharePlace | undefined) {
  // One step in the history: the place opened replaces the one Back came to.
  resolving.value = true;
  person.value = undefined;
  death.value = undefined;
  const f = at && fights.value[at.fight - 1];
  const pull = at && f?.pulls.find((p) => p.number === at.pull);
  if (f && pull) {
    selected.value = pull.window.key;
    view.value = "pull";
    const member = at.member;
    if (member !== undefined)
      person.value = [...membersOf(f)].find(([, n]) => n === member)?.[0];
  } else viewShared();
  await nextTick();
  resolving.value = false;
  addressed = place.value;
  nav.sync();
}
// A shared pull opens on its pull page, a shared file on its fights.
const viewShared = () => {
  const ready =
    viewer.value.status === "ready" ? viewer.value.share : undefined;
  if (ready?.payload.scope.kind === "window" && selected.value)
    select(selected.value);
  else showFights();
};
const opened = computed(() =>
  viewer.value.status === "ready" ? viewer.value.share : undefined,
);
// The address of the share's page on screen, for passing on.
const here = computed(() => `${location.origin}${urlOf(place.value) ?? ""}`);
// The shares made in this browser; a page opened from a share link neither makes nor lists them.
const myShares = viewing
  ? undefined
  : useMyShares(
      () =>
        openShares(typeof indexedDB === "undefined" ? undefined : indexedDB),
      { deleteShare },
    );
const shareDialog = ref<InstanceType<typeof ShareDialog>>();
const settingsOpen = ref(false);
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
// Bytes read over all chosen files, for the reading bar.
const progress = computed(() => {
  const total = entries.value.reduce((sum, e) => sum + e.file.size, 0);
  const read = entries.value.reduce(
    (sum, e) =>
      sum + (e.state === "done" || e.state === "error" ? e.file.size : e.read),
    0,
  );
  return total ? read / total : 0;
});
const inScope = computed(() => new Set(scope.value));
// Positions in entries of the files shown.
const scoped = computed(() =>
  entries.value.flatMap((e, i) => (inScope.value.has(keyOf(e)) ? [i] : [])),
);
const scopeBusy = computed(() =>
  scoped.value.some((i) => {
    const s = entries.value[i]?.state;
    return s === "waiting" || s === "reading";
  }),
);
const rulesOf = (e: Entry) => {
  const { region, version } = gameOf(e);
  return rulesFor(region, version) ?? "";
};
const groups = computed(() =>
  groupFiles(
    entries.value.map((e) =>
      inScope.value.has(keyOf(e)) && e.report
        ? reportAt(e.report, rulesOf(e))
        : undefined,
    ),
  ),
);
const fights = computed(() =>
  listFights(
    groups.value,
    viewer.value.status === "ready"
      ? firstPullOf(viewer.value.share.payload)
      : 1,
  ),
);
// Windows without damage data (towns, fields) have no page of their own; the fights page counts them.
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
const label = computed(() => labelIn(fight.value));
const fightName = (f: Fight) =>
  fightNameIn(f, fights.value, t("groups.unknownZone"), t("nameColon"));
const supportIn = (file: number) => {
  const e = entries.value[file];
  if (!e?.header) return undefined;
  const { region, version } = gameOf(e);
  return supportOf(e.header, region, version);
};
// A file's analysis version when a saved report from an earlier version computed it.
const staleOf = (file: number) => entries.value[file]?.stale;
provide(STALE, staleOf);
// What the page shows was computed by an older analysis version: the pull shown, or some pull of the fights shown.
const staleShown = computed(() =>
  staleNotice(
    entries.value.map((e) => e.stale),
    view.value === "pull"
      ? { view: "pull", file: current.value?.file }
      : view.value === "fights"
        ? { view: "fights", files: scoped.value }
        : { view: "home" },
  ),
);
// On wide screens the bar stays at the top, so the warning sticks just below it.
const barHeight = ref(0);
let barObserver: ResizeObserver | undefined;
// What the share button offers: the pull on screen, and the whole file it comes from, or on the fights page each
// file shown. Only a file read to the end can be shared.
const finished = (file: number) => {
  const e = entries.value[file];
  return (e?.state === "done" && !e.partial && e.report) || undefined;
};
type Choice = ShareChoice & {
  file: number;
  scope: SliceScope;
  pullNumber?: number;
};
const shownFiles = computed(() =>
  view.value === "pull" && current.value ? [current.value.file] : scoped.value,
);
// The logs in the share button's reach that it cannot offer, and why.
const shareBlocked = computed(() => {
  const out: ShareBlock[] = [];
  for (const i of shownFiles.value) {
    const e = entries.value[i];
    if (!e) continue;
    if (e.state === "waiting" || e.state === "reading")
      out.push({ file: e.file.name, reason: "reading" });
    else if (e.state === "error" || e.partial)
      out.push({ file: e.file.name, reason: "incomplete" });
  }
  return out;
});
const shareChoices = computed(() => {
  const out: Choice[] = [];
  const w = current.value;
  if (
    view.value === "pull" &&
    w?.status === "summary" &&
    finished(w.file) &&
    fight.value
  ) {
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
  for (const i of shownFiles.value) {
    const e = entries.value[i];
    if (!e || !finished(i)?.windows.some((x) => x.status === "summary"))
      continue;
    const report = finished(i);
    const days = report
      ? [...new Set(report.windows.map((w) => startDay(w.startMs)))]
      : [];
    const count = report ? listFights(groupFiles([report])).length : 0;
    const sub = t(
      "share.fileSub",
      { days: days.join(t("partSep")), n: count },
      count,
    );
    const zones = report ? summarize(report).zones : [];
    out.push({
      id: `file-${i}`,
      kind: "file",
      label: zones.length ? list(zones) : sub,
      sub,
      file: i,
      scope: { kind: "file" },
    });
  }
  return out;
});
// The share as it would be sent, encrypted once for its size and kept to send as it is.
const prepared = preparedShares();
function prepare(choice: Choice, names: boolean) {
  const entry = entries.value[choice.file];
  const report = entry?.report;
  if (!report) return Promise.reject(Error("no report"));
  const gameVersion = rulesOf(entry);
  return prepared.get(`${choice.id}|${names}|${gameVersion}`, report, () =>
    afterPaint().then(() =>
      prepareShare({
        report,
        scope: choice.scope,
        names,
        analysisVersion: entry.stale ?? ANALYSIS_VERSION,
        gameVersion,
        ...(choice.pullNumber === undefined
          ? {}
          : { pullNumber: choice.pullNumber }),
      }),
    ),
  );
}
const measureShare = async (id: string, names: boolean) => {
  const choice = shareChoices.value.find((c) => c.id === id);
  if (!choice) return undefined;
  try {
    return (await prepare(choice, names)).blob.length;
  } catch {
    return undefined;
  }
};
const previewShare = (id: string, names: boolean) => {
  const choice = shareChoices.value.find((c) => c.id === id);
  const report = choice && entries.value[choice.file]?.report;
  if (!choice || !report) return [];
  const w = current.value;
  return sharePreview(
    report,
    choice.scope,
    names,
    w && w.file === choice.file ? w.windowId : undefined,
  );
};
async function makeShare(
  id: string,
  names: boolean,
  retention: RetentionDays,
): Promise<ShareResult> {
  const choice = shareChoices.value.find((c) => c.id === id);
  const entry = choice && entries.value[choice.file];
  if (!choice || !entry?.report || !myShares)
    return { ok: false, problem: "failed" };
  const ready = await prepare(choice, names).catch(() => undefined);
  const made = await createShare(
    {
      report: entry.report,
      scope: choice.scope,
      names,
      retention,
      analysisVersion: entry.stale ?? ANALYSIS_VERSION,
      gameVersion: rulesOf(entry),
      ...(choice.pullNumber === undefined
        ? {}
        : { pullNumber: choice.pullNumber }),
      label: choice.label,
      origin: location.origin,
    },
    { paint: afterPaint, prepared: ready },
  );
  if (!made.ok) return made;
  prepared.sent(ready);
  return { ...made, kept: await myShares.add(made.share) };
}
const removeShare = (id: string) =>
  myShares ? myShares.remove(id) : Promise.resolve("storage" as const);
const select = (key: string) => {
  selected.value = key;
  view.value = "pull";
  scrollTo({ top: 0 });
};
const showFights = (keys?: readonly string[]) => {
  if (keys) scope.value = keys;
  view.value = "fights";
  person.value = undefined;
  death.value = undefined;
  scrollTo({ top: 0 });
};
const goHome = () => {
  view.value = "home";
  person.value = undefined;
  death.value = undefined;
  routeProblem.value = undefined;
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
// Why the last saved report could not be opened, shown on the home page.
const savedProblem = ref<"failed">();
// Found by file, not position: Stop may change the list while a save runs.
const markKept = (key: string, kept: Kept | undefined) => {
  const index = entries.value.findIndex((e) => keyOf(e) === key);
  if (index >= 0) patch(index, { kept });
};
async function keep(index: number, actors: ActorReport | undefined) {
  const entry = entries.value[index];
  if (!entry?.report || !actors || !(entry.file instanceof Blob)) return;
  const key = keyOf(entry);
  patch(index, { kept: "saving" });
  markKept(key, await saved.keep(entry, actors, headOf(entry.file)));
}
// Region and version changes follow the file into its saved report.
const change = (index: number, change: Partial<Entry>) => {
  patch(index, change);
  const entry = entries.value[index];
  if (entry?.kept === "saved")
    void saved.update(keyOf(entry), {
      region: entry.region,
      version: entry.version,
    });
};
// A saved report's region or version, and the open file it came from.
const changeSaved = (
  id: string,
  change: { region?: string; version?: string },
) => {
  const meta = saved.list.value.find((m) => m.id === id);
  if (!meta) return;
  const next = { region: meta.region, version: meta.version, ...change };
  void saved.update(id, next);
  const index = entries.value.findIndex((e) => keyOf(e) === id);
  if (index >= 0) patch(index, next);
};
// A report deleted here or in another tab is no longer marked as saved on the file list, and a problem
// opening one no longer applies.
watch(saved.list, (list) => {
  savedProblem.value = undefined;
  const ids = new Set(list.map((m) => m.id));
  if (entries.value.some((e) => e.kept === "saved" && !ids.has(keyOf(e))))
    entries.value = entries.value.map((e) =>
      e.kept === "saved" && !ids.has(keyOf(e))
        ? Object.freeze({ ...e, kept: undefined })
        : e,
    );
});
// Resolves once ready() holds.
const until = (ready: () => boolean) =>
  new Promise<void>((resolve) => {
    if (ready()) return resolve();
    const stop = watch(ready, (ok) => {
      if (!ok) return;
      stop();
      resolve();
    });
  });
// Adds a saved report after the open files, numbered as if its log were read next; while files are being read it
// waits, because their player numbers are not final yet.
async function openKept(meta: SavedMeta): Promise<boolean> {
  const open = () =>
    entries.value.some((e) => keyOf(e) === meta.id && settled(e));
  if (open()) return true;
  await until(() => !busy.value);
  const body = await saved.load(meta.id);
  if (!body || typeof body === "string") return false;
  await until(() => !busy.value);
  if (open()) return true;
  const map = new Map(players);
  let report: ReturnType<typeof numberReport>;
  try {
    report = numberReport(body.actors, map);
  } catch {
    return false;
  }
  players = [...map];
  entries.value = openSavedIn(entries.value, meta, entryOf(meta, report));
  return true;
}
// The files a page opens, by key: open ones as they are, saved ones loaded. A report from an earlier analysis
// version opens with a warning; one from a newer version, or in a shape this page does not know, does not.
async function load(keys: readonly string[]): Promise<boolean> {
  for (const key of keys) {
    const meta = saved.list.value.find((m) => m.id === key);
    const at = entries.value.find((e) => keyOf(e) === key);
    // A new read of a saved report's log that failed or stopped gives way to the saved report.
    if (at && (settled(at) || !meta)) continue;
    const fresh = meta && freshness(meta);
    if (!meta || (fresh !== "current" && fresh !== "older")) return false;
    if (!(await openKept(meta))) return false;
  }
  return true;
}
async function show(keys: readonly string[]) {
  savedProblem.value = undefined;
  if (!(await load(keys))) {
    savedProblem.value = "failed";
    return;
  }
  notice.value = undefined;
  showFights(keys);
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
      patch(index, {
        header: data.header,
        guess: data.guess,
        report: data.report,
        partial: true,
      });
      return;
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
        guess: data.guess,
        report: data.report,
        partial: false,
      });
      // The sample is made-up data and is not saved.
      if (!entries.value[index]?.sample) void keep(index, data.actors);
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
function open(list: FileList | null | undefined) {
  const next = addFiles(entries.value, [...(list ?? [])], saved.list.value);
  notice.value =
    next.duplicates.length > 0
      ? { kind: "duplicate", keys: next.duplicates }
      : undefined;
  updating = next.updates;
  updated = [];
  entries.value = next.entries;
  const picked = new Set([...(list ?? [])].map(fileKey));
  hidden.value = new Set([...hidden.value].filter((k) => !picked.has(k)));
  pump();
}
// A log read again for an older report says so once it is read to the end; one that failed or stopped drops out.
watch(entries, (list) => {
  if (updating.length === 0) return;
  const state = (key: string) => list.find((e) => keyOf(e) === key);
  const done = updating.filter((k) => {
    const e = state(k);
    return e?.state === "done" && !e.partial;
  });
  updating = updating.filter((k) => {
    const e = state(k);
    return e?.state === "waiting" || e?.state === "reading";
  });
  if (done.length === 0) return;
  updated = [...updated, ...done];
  notice.value = { kind: "updated", keys: updated };
});
// Logs chosen from a stale report's tip go home, where their reading shows.
provide(PICK_LOGS, (files) => {
  open(files);
  if (view.value !== "home") goHome();
});
// The sample is read like a chosen log, once per visit.
async function sampleKey() {
  const at = entries.value.find((e) => e.sample);
  if (at) return keyOf(at);
  const file = await sampleFile();
  entries.value = addSample(entries.value, file);
  pump();
  return fileKey(file);
}
async function openSample() {
  notice.value = undefined;
  showFights([await sampleKey()]);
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
// Unsaved files taken off the home list; they stay open for pages that show them.
const hidden = shallowRef<ReadonlySet<string>>(new Set());
const dismiss = (key: string) => {
  hidden.value = new Set([...hidden.value, key]);
};
// The report deleted last, kept in memory for ten seconds so it can be put back.
const deleted = shallowRef<{
  title: string;
  restore: { meta: SavedMeta; body: SavedBody } | undefined;
}>();
async function deleteSaved(id: string, title: string) {
  const meta = saved.list.value.find((m) => m.id === id);
  const body = await saved.load(id);
  if (!(await saved.remove(id))) return;
  // A failed or stopped new read of its log goes with it.
  dismiss(id);
  deleted.value = {
    title,
    restore:
      meta && body && typeof body !== "string" ? { meta, body } : undefined,
  };
}
async function undo() {
  const restore = deleted.value?.restore;
  deleted.value = undefined;
  if (restore) await saved.put(restore.meta, restore.body);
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

// The address of the page shown (route.ts). Opening one waits for its reports; meanwhile the page records nothing
// and keeps the address it was opened with.
const start = viewing ? undefined : parseRoute(location.pathname);
const resolving = ref(start?.kind === "log");
// Why an address does not open here: no saved report has its ref, or a newer Mneme saved it.
const routeProblem = ref<"missing" | "newer">();
const refOf = (key: string) => {
  if (entries.value.find((e) => keyOf(e) === key)?.sample) return SAMPLE_REF;
  const ref = saved.list.value.find((m) => m.id === key)?.ref;
  return ref && isRef(ref) ? ref : undefined;
};
// The scope's refs, or undefined while one of its files has none (unsaved): those pages stay at "/".
const refs = computed(() => {
  const all = scope.value.map(refOf);
  return all.length && all.every((r) => r !== undefined) ? all : undefined;
});
// shared: the numbers of a share's page, which has no refs.
const routeOf = (
  level: "fights" | "pull" | "person",
  shared = false,
): Route | undefined => {
  const listed = shared ? [] : refs.value;
  if (!listed) return undefined;
  const at: Route = { kind: "log", refs: listed };
  const f = fight.value;
  const pull = f?.pulls.find((p) => p.window.key === selected.value);
  if (level === "fights" || !f || !pull) return at;
  return {
    ...at,
    fight: fights.value.indexOf(f) + 1,
    pull: pull.number,
    member:
      level === "person" && person.value !== undefined
        ? membersOf(f).get(person.value)
        : undefined,
  };
};
const hrefOf = (level: "fights" | "pull" | "person") => {
  const route = routeOf(level);
  return route ? routePath(route) : "/";
};
// An address that found nothing stays in the address bar, so a reload tries it again.
// A share's places keep its id and key: /s/<id>/<fight>/<pull>/p<member>#<key>.
const shareUrlOf = (p: Place) => {
  if (!link || viewer.value.status !== "ready") return undefined;
  const route =
    p.view === "pull"
      ? routeOf(p.person === undefined ? "pull" : "person", true)
      : undefined;
  return `${sharePlacePath(link.id, route?.kind === "log" && route.fight !== undefined && route.pull !== undefined ? { fight: route.fight, pull: route.pull, ...(route.member === undefined ? {} : { member: route.member }) } : undefined)}#${link.key}`;
};
const urlOf = (p: Place) =>
  viewing
    ? shareUrlOf(p)
    : resolving.value || routeProblem.value
      ? undefined
      : p.view === "home"
        ? "/"
        : hrefOf(
            p.view === "fights"
              ? "fights"
              : p.person === undefined
                ? "pull"
                : "person",
          );
const place = computed<Place>(() => {
  const keys = scope.value.join("\n");
  return view.value === "pull"
    ? {
        view: "pull",
        scope: keys,
        selected: selected.value,
        person: person.value,
        death: death.value,
      }
    : view.value === "fights"
      ? { view: "fights", scope: keys }
      : { view: "home" };
});
const nav = createNav(history, () => place.value, urlOf);
// Scroll and focus are read before the change renders (pre flush), so they belong to the place left.
watch(place, () => {
  if (!resolving.value)
    nav.record(Math.round(scrollY), document.activeElement?.id || undefined);
});
// A place whose address changed while it was shown (its report got saved) writes the new one.
let addressed = place.value;
watch(
  () => [place.value, urlOf(place.value)] as const,
  ([p, url]) => {
    const same = p === addressed;
    addressed = p;
    if (same && url !== undefined && url !== location.pathname) nav.sync();
  },
);
async function openRoute(route: Route | undefined) {
  resolving.value = true;
  routeProblem.value = undefined;
  person.value = undefined;
  death.value = undefined;
  try {
    if (route?.kind !== "log") {
      view.value = "home";
      return;
    }
    view.value = "fights";
    scope.value = [];
    await saved.ready;
    const keys: string[] = [];
    for (const ref of route.refs) {
      if (ref === SAMPLE_REF) {
        keys.push(await sampleKey());
        continue;
      }
      const meta = saved.list.value.find((m) => m.ref === ref);
      if (meta && freshness(meta) === "newer") {
        routeProblem.value = "newer";
        return;
      }
      if (!meta || !(await load([meta.id]))) {
        routeProblem.value = "missing";
        return;
      }
      keys.push(meta.id);
    }
    scope.value = keys;
    if (route.fight === undefined) return;
    await until(() => !scopeBusy.value);
    const f = fights.value[route.fight - 1];
    const pull = f?.pulls.find((p) => p.number === route.pull);
    if (!f || !pull) return;
    selected.value = pull.window.key;
    view.value = "pull";
    if (route.member !== undefined)
      person.value = [...membersOf(f)].find(([, n]) => n === route.member)?.[0];
  } finally {
    await nextTick();
    resolving.value = false;
    addressed = place.value;
    nav.sync();
  }
}
// The path bar: the logs shown, the fight and pull, the member.
// The footer's explanations, also opened by their old addresses (#method, #support, #privacy).
const ABOUT: readonly AboutTopic[] = [
  "method",
  "support",
  "privacy",
  "sources",
];
const aboutOf = (hash: string) =>
  ABOUT.find((k) => `#${k}` === hash) as AboutTopic | undefined;
const about = ref<AboutTopic | undefined>(aboutOf(startHash));
const closeAbout = () => {
  about.value = undefined;
  if (aboutOf(location.hash))
    history.replaceState(
      history.state,
      "",
      location.pathname + location.search,
    );
};
const scopeDays = computed(() => {
  const starts = fights.value.flatMap((f) =>
    f.pulls.map((p) => p.window.startMs),
  );
  if (starts.length === 0) return t("fights.title");
  return startDays(Math.min(...starts), Math.max(...starts));
});
const scopeTitle = computed(() =>
  scope.value.length > 1
    ? t(
        "fights.logs",
        { days: scopeDays.value, n: scope.value.length },
        scope.value.length,
      )
    : scopeDays.value,
);
// Date › fight › pull › member; the date and the fight both lead to the fights page.
const crumbs = computed(() => {
  if (view.value === "home" || routeProblem.value) return [];
  const out: { label: string; href: string; badge?: string }[] = [
    {
      label: scopeDays.value,
      href: hrefOf("fights"),
      ...(scope.value.length > 1
        ? {
            badge: t(
              "fights.logCount",
              { n: scope.value.length },
              scope.value.length,
            ),
          }
        : {}),
    },
  ];
  const f = fight.value;
  const pull = f?.pulls.find((p) => p.window.key === selected.value);
  if (view.value !== "pull" || !f || !pull) return out;
  out.push({ label: fightName(f), href: hrefOf("fights") });
  out.push({
    label: t("session.pull", { n: pull.number }),
    href: hrefOf("pull"),
  });
  if (person.value !== undefined)
    out.push({ label: label.value(person.value), href: hrefOf("person") });
  return out;
});
const go = (index: number) => {
  if (index <= 1) showFights();
  else {
    person.value = undefined;
    death.value = undefined;
  }
};
const restorable = (p: Place) =>
  p.view === "home" ||
  ((p.scope ?? "")
    .split("\n")
    .every((k) => entries.value.some((e) => keyOf(e) === k)) &&
    (p.view !== "pull" ||
      groupFiles(
        entries.value.map((e) =>
          (p.scope ?? "").split("\n").includes(keyOf(e)) ? e.report : undefined,
        ),
      ).some((g) => g.windows.some((w) => w.key === p.selected))));
const onPop = async (event: PopStateEvent) => {
  // An explanation's address typed or linked on this page opens it over the page, which stays.
  const topic = aboutOf(location.hash);
  if (topic) {
    about.value = topic;
    return;
  }
  const entry = nav.restore(event.state);
  if (!entry || !restorable(entry.place)) {
    if (!viewing) await openRoute(parseRoute(location.pathname));
    else if (opened.value) await showShared(shareLocation(location)?.at);
    return;
  }
  const p = entry.place;
  routeProblem.value = undefined;
  view.value = p.view;
  if (p.view !== "home") {
    const keys = (p.scope ?? "").split("\n");
    if (keys.join("\n") !== scope.value.join("\n")) scope.value = keys;
  }
  if (p.view === "pull") selected.value = p.selected;
  person.value = p.person;
  death.value = p.death;
  await nextTick();
  if (!samePlace(place.value, p)) nav.sync();
  await nextTick();
  scrollTo({ top: entry.scroll });
  restoredFocus(entry.focus, document.activeElement, document)?.focus({
    preventScroll: true,
  });
};
let releaseAnchor = () => {};
if (viewing) void openLink();
else if (start?.kind === "log") void openRoute(start);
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
    v-model:show-names="showNames"
    :crumbs="crumbs"
    :names="
      view !== 'home' && !routeProblem && (!opened || opened.payload.names)
    "
    @home="viewing ? viewShared() : goHome()"
    @go="go"
    @settings="settingsOpen = true"
  >
    <template #end="{ narrow }">
      <SendButton
        v-if="
          !viewing &&
          view !== 'home' &&
          (shareChoices.length > 0 || shareBlocked.length > 0)
        "
        :label="t('share.button')"
        :icon-only="narrow"
        @click="shareDialog?.open()"
      />
      <LinkActions v-if="opened" :link="here" regular />
    </template>
  </TopBar>
  <ShareBanner v-if="opened" :share="opened" :fights="fights.length" />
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
  <div id="band"></div>
  <div v-if="busy && view !== 'home'" class="reading" role="status">
    <span class="track" aria-hidden="true"
      ><span :style="{ width: `${progress * 100}%` }"></span></span
    >
    <p>
      {{ t("fights.reading", { p: Math.floor(progress * 100) }) }}
      <button type="button" class="btn" @click="cancel">
        {{ t("files.stop") }}
      </button>
    </p>
  </div>
  <div v-if="updateReady" class="update" role="status">
    {{ t("update.ready") }}
    <button type="button" class="btn small primary" @click="updateSW(true)">
      {{ t("update.reload") }}
    </button>
    <button type="button" class="btn small" @click="updateReady = false">
      {{ t("update.later") }}
    </button>
  </div>
  <main :class="view" tabindex="-1">
    <ShareHome
      v-if="viewing && (!opened || fights.length === 0)"
      :state="viewer"
      @retry="openLink"
    />
    <HomeView
      v-else-if="view === 'home'"
      :entries="entries"
      :hidden="hidden"
      :notice="notice"
      :saved="saved.list.value"
      :saved-status="saved.status.value"
      :saved-problem="savedProblem"
      :share-count="myShares?.list.value.length ?? 0"
      :deleted="
        deleted && { title: deleted.title, undo: deleted.restore !== undefined }
      "
      @open="open"
      @sample="openSample"
      @show="show"
      @stop="cancel"
      @dismiss="dismiss"
      @patch="change"
      @patch-saved="changeSaved"
      @delete-saved="deleteSaved"
      @undo="undo"
      @close-notice="notice = undefined"
      @forget="deleted = undefined"
    >
      <template v-if="myShares" #shares-tools>
        <MySharesTools
          :shares="myShares.list.value"
          :status="myShares.status.value"
          :clear="myShares.clear"
        />
      </template>
      <template v-if="myShares" #shares>
        <MyShares
          :shares="myShares.list.value"
          :status="myShares.status.value"
          :expired="myShares.expired"
          :remove="myShares.remove"
        />
      </template>
    </HomeView>
    <StatusCard
      v-else-if="routeProblem"
      :tone="routeProblem === 'newer' ? 'info' : 'bad'"
      :title="t(`route.${routeProblem}`)"
      :body="t(`route.${routeProblem}Body`)"
    >
      <button
        v-if="routeProblem === 'newer'"
        type="button"
        class="btn primary"
        @click="updateSW(true)"
      >
        {{ t("update.reload") }}
      </button>
      <button type="button" class="btn" @click="goHome">
        {{ t("route.home") }}
      </button>
    </StatusCard>
    <p v-else-if="resolving" class="note" role="status">
      {{ t("route.opening") }}
    </p>
    <template v-else-if="view === 'fights'">
      <StatusCard
        v-if="fights.length === 0 && !scopeBusy"
        tone="hold"
        :title="t('files.noWindows')"
        :body="t('route.noFightsBody')"
      >
        <button type="button" class="btn" @click="goHome">
          {{ t("route.home") }}
        </button>
      </StatusCard>
      <FightsView
        v-else
        :fights="fights"
        :title="scopeTitle"
        :idle="idle"
        :support="supportIn"
        @select="select"
      />
    </template>
    <template v-else-if="current">
      <PullView
        v-if="current.status === 'summary'"
        v-model:person="person"
        v-model:death="death"
        :window="current"
        :fight="fight"
        :fights="fights"
        :label="label"
        :support="supportIn"
        @select="select"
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
    :preview="previewShare"
    :measure="measureShare"
  />
  <SettingsSheet
    v-model:language="language"
    v-model:scheme="scheme"
    v-model:names="showNames"
    :players="view !== 'home' && !routeProblem"
    :open="settingsOpen"
    :browser-locale="browserLocale"
    :system-dark="systemDark"
    :data="
      myShares
        ? {
            reports: saved.list.value.length,
            shares: myShares.list.value.length,
          }
        : undefined
    "
    @close="settingsOpen = false"
    @clear="saved.clear"
  />
  <AboutSheet :topic="about" @close="closeAbout" />
  <footer class="foot">
    <p class="links">
      <a
        v-for="k in ABOUT"
        :key="k"
        :href="`#${k}`"
        @click.prevent="about = k"
        >{{
          t(k === "sources" ? "footer.sources" : `home.${k}`)
        }}</a
      >
    </p>
    <p class="project">
      <a href="https://github.com/progamesigner/mneme" rel="noreferrer"
        >GitHub</a
      >
      <span aria-hidden="true">・</span>
      <span lang="en">{{ APP_VERSION }}</span>
    </p>
    <p lang="en">
      FINAL FANTASY is a registered trademark of Square Enix Holdings Co., Ltd.
      © SQUARE ENIX
    </p>
  </footer>
</template>

<style scoped>
/* A phone: the band of attempts or members reads as part of the page bar, with no line between them. */
@media (width < 720px) {
  .bar:has(+ #band:not(:empty)) {
    border-bottom-color: transparent;
  }
}
/* Widths from the boards, padding included: home 1000, fights 1120, a pull and a member 1200. */
main {
  box-sizing: border-box;
  flex: 1 0 auto;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 28px 24px 64px;
  /* Focus lands on main after Back when the control used before is gone; it is a start point, not a control. */
  &:focus {
    outline: none;
  }
}
main.fights {
  max-width: 1120px;
  padding-top: 24px;
}
main.home {
  max-width: 1000px;
  padding-top: 40px;
  padding-bottom: 40px;
}
@media (width < 720px) {
  main {
    padding: 16px 16px 32px;
  }
  main.home {
    padding-top: 20px;
  }
}
/* Reading goes on while the fights already read can be opened. */
.reading {
  background: var(--panel);
  border-bottom: 1px solid var(--hair);
}
.reading .track {
  display: block;
  height: 4px;
  background: var(--hair);
}
.reading .track span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.reading p {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: center;
  gap: 8px 12px;
  margin: 0;
  padding: 6px 12px;
  color: var(--muted);
  font-size: var(--fs-body);
}
.reading .btn {
  min-height: var(--hit);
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
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 20px 24px 28px;
  border-top: 1px solid var(--hair);
  color: var(--muted);
  font-size: 13px;
  text-align: center;
}
.foot p {
  margin: 0;
}
.foot a {
  color: var(--accent);
  text-underline-offset: 3px;
}
.links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 20px;
  font-size: 14px;
}
.project {
  line-height: 1.7;
}
/* A phone: the explanations stack as their own lines, each a full touch target. */
@media (width < 720px) {
  .foot {
    align-items: stretch;
    gap: 12px;
    padding: 20px 16px 28px;
    text-align: start;
  }
  .links {
    flex-direction: column;
    gap: 0;
  }
  .links a {
    display: flex;
    align-items: center;
    min-height: var(--hit);
  }
}
</style>
