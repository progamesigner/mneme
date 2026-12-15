<script setup lang="ts">
import { registerSW } from "virtual:pwa-register";
import { Activity } from "@lucide/vue";
import type { LogHeader } from "@review/source-act";
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
  watch,
} from "vue";
import DamageTimeline from "./DamageTimeline.vue";
import GameIcon from "./GameIcon.vue";
import { actionIcon, jobIcon } from "./icons";
import { playerGauges } from "./job-gauges";
import {
  type Advice,
  badWeaves,
  cooldownUses,
  type DeathReport,
  type DeathSource,
  deadSpans,
  defensiveUses,
  type EffectUptime,
  GCD_LOCK_MS,
  gcdIdle,
  groupFiles,
  killingBlow,
  MIN_GCD_INTERVALS,
  mergeSpans,
  mitigationNames,
  playerAdvice,
  type RecapReport,
  type Report,
  type SkillRow,
  statusesAt,
  type WindowEvent,
  windowEvents,
} from "./report";
import type { WorkerMessage, WorkerRequest } from "./report.worker";
import { supportOf } from "./support";

// One entry per chosen file, in reading order; replaced as a whole on every change.
type Entry = Readonly<{
  file: File;
  state: "waiting" | "reading" | "done" | "error";
  read: number;
  header: LogHeader | undefined;
  report: Report | undefined;
  // True while report holds only the windows read so far, and after reading was stopped part way.
  partial: boolean;
  failure: string | undefined;
  // Manual corrections kept for this visit only; the analysis does not use them yet.
  region: string;
  version: string;
}>;
const entries = shallowRef<readonly Entry[]>([]);
// Files dropped at the last pick because they were chosen before.
const duplicates = ref(0);
// Actor id to player number, carried from file to file so a player keeps one number.
let players: [number, number][] = [];
// The map of the latest partial report, which numbers it if reading stops before the file is done.
let partialPlayers: [number, number][] = [];
const selected = ref<string>();
// The member whose personal analysis is open; undefined shows the team overview.
const person = ref<number>();
// The death whose recap is open, as "windowKey:index".
const openDeath = ref<string>();
// Party buff columns per status id instead of merged per cactbot entry.
const splitIds = ref(false);
// Character names instead of player numbers; off by default and never stored.
const showNames = ref(false);
const label = (player: number) => {
  if (showNames.value)
    for (const e of [...entries.value].reverse()) {
      const name = e.report?.names[player];
      if (name) return name;
    }
  return `玩家 ${player}`;
};
let worker: Worker | undefined;
// A newer version is downloaded and waits; the bar offers to switch to it.
const updateReady = ref(false);
const updateSW = registerSW({
  onNeedRefresh() {
    updateReady.value = true;
  },
});

const number = new Intl.NumberFormat("zh-TW", { maximumFractionDigits: 0 });
const kindText = { gcd: "GCD", ogcd: "能力技", other: "—" } as const;
// Table recast in seconds, with the charge count when an action stores more than one use.
const recastText = (k: SkillRow) =>
  k.recastMs === undefined
    ? "—"
    : `${k.recastMs / 1000} 秒${(k.charges ?? 0) > 1 ? `，${k.charges} 次` : ""}`;
const clock = new Intl.DateTimeFormat("zh-TW", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h23",
});
const day = new Intl.DateTimeFormat("zh-TW", {
  month: "numeric",
  day: "numeric",
});
const percent = (share: number) => `${Math.round(share * 100)}%`;
// Boss HP keeps one decimal: wipes near the end differ by fractions of a percent.
const remaining = (share: number) => `${(share * 100).toFixed(1)}%`;
const mb = (bytes: number) => (bytes / 1048576).toFixed(1);
const size = (bytes: number) =>
  bytes < 1048576 ? `${Math.ceil(bytes / 1024)} KB` : `${mb(bytes)} MB`;
const duration = (ms: number | undefined) =>
  ms === undefined
    ? "未結束"
    : `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
// The plugin's region setting names; others are shown as written.
const regionNames: Record<string, string> = {
  Global: "國際",
  TraditionalChinese: "繁中",
  Chinese: "中國",
  Korean: "韓國",
};
const regionText = (region: string | undefined) =>
  region === undefined ? "未記錄" : (regionNames[region] ?? region);
const busy = computed(() =>
  entries.value.some((e) => e.state === "waiting" || e.state === "reading"),
);
const missingText = {
  plugin: "找不到外掛版本",
  region: "沒有地區",
  version: "請填遊戲版本",
  combination: "這個組合還沒有樣本",
} as const;
const supportText = (e: Entry) => {
  const s = supportOf(e.header, e.region, e.version);
  return s.verified
    ? `已驗證（${regionText(s.region)} ${s.version}）`
    : `未驗證：${s.missing.map((m) => missingText[m]).join("、")}`;
};
const statusText = (e: Entry) => {
  if (e.state === "waiting") return "等待讀取";
  if (e.state === "reading")
    return `讀取中 ${mb(e.read)} / ${mb(e.file.size)} MB${
      e.report ? `，已開放 ${e.report.windows.length} 個時段` : ""
    }`;
  if (e.state === "error") return `無法讀取：${e.failure}`;
  if (e.report === undefined) return "不是 ACT Network 紀錄，已略過";
  if (e.partial)
    return `已停止：讀到 ${mb(e.read)} / ${mb(e.file.size)} MB，${e.report.windows.length} 個時段`;
  return `${e.report.windows.length} 個戰鬥時段`;
};
const formatText = (header: LogHeader | undefined) =>
  header?.plugin === undefined
    ? "ACT 紀錄（找不到外掛版本行）"
    : `ACT 外掛 ${header.plugin}`;
// Stays with only empty or invalid windows (fields, towns) fold away below the rest.
const groups = computed(() => {
  const all = groupFiles(entries.value.map((e) => e.report));
  const active = all.filter((g) =>
    g.windows.some((w) => w.status === "summary"),
  );
  return { all, active, idle: all.filter((g) => !active.includes(g)) };
});
// Legends add the date once the windows span more than one day.
const manyDays = computed(
  () => new Set(groups.value.all.map((g) => day.format(g.startMs))).size > 1,
);
const groupTime = (ms: number) =>
  manyDays.value ? `${day.format(ms)} ${clock.format(ms)}` : clock.format(ms);
const showIdle = ref(false);
const shownGroups = computed(() =>
  showIdle.value || groups.value.active.length === 0
    ? [...groups.value.active, ...groups.value.idle]
    : groups.value.active,
);
const current = computed(() =>
  groups.value.all
    .flatMap((g) => g.windows)
    .find((w) => w.key === selected.value),
);
const elapsed = (ms: number) =>
  `${Math.floor(ms / 60000)}:${((ms % 60000) / 1000).toFixed(1).padStart(4, "0")}`;
const deathCount = (player: number) =>
  current.value?.deaths.filter((d) => d.player === player).length ?? 0;
const jobOf = (player: number) => {
  const job = current.value?.rows.find(
    (r) => r.player === player,
  )?.abbreviation;
  return job === undefined || job === "unknown" ? "未知" : job;
};
const sourceText = (source: DeathSource) =>
  source.kind === "enemy"
    ? source.name
    : source.kind === "player"
      ? label(source.player)
      : "未記錄";
// The first revive of the dead player after the death and before that player's next death.
const reviveText = (i: number) => {
  const w = current.value;
  const death = w?.deaths[i];
  if (!w || !death) return undefined;
  const next = w.deaths.find(
    (d, j) => j > i && d.player === death.player,
  )?.offsetMs;
  const revive = w.revives.find(
    (r) =>
      r.player === death.player &&
      r.offsetMs >= death.offsetMs &&
      (next === undefined || r.offsetMs < next),
  );
  if (!revive) return undefined;
  const after = ((revive.offsetMs - death.offsetMs) / 1000).toFixed(1);
  return revive.raiser === undefined
    ? `${after} 秒後復活`
    : `${after} 秒後由${label(revive.raiser)} 復活`;
};
// One player's rebuilt gauges as table rows (seconds for a timer gauge); undefined for a job without a table.
const MAX_WASTE_TIMES = 6;
const gaugeRows = (player: number) => {
  const w = current.value;
  const g = w && playerGauges(w, player);
  if (!g) return undefined;
  const n = (x: number) => (Number.isInteger(x) ? String(x) : x.toFixed(1));
  return {
    missing: g.missing,
    rows: g.tracks.map((t) => {
      const s = (x: number) => (t.timer ? `${Math.round(x / 1000)} 秒` : n(x));
      const times = t.wastes
        .slice(0, MAX_WASTE_TIMES)
        .map(([at]) => elapsed(at));
      const more = t.wastes.length - times.length;
      return {
        key: t.key,
        name: t.name,
        generated: s(t.generated),
        spent: t.timer ? "—" : s(t.spent),
        wasted: s(t.wasted),
        when:
          times.length === 0
            ? "—"
            : `${times.join("、")}${more > 0 ? ` 等 ${t.wastes.length} 次` : ""}`,
        note: t.timer
          ? `中斷 ${t.down.length} 次，共 ${Math.round(t.down.reduce((a, [x, y]) => a + y - x, 0) / 1000)} 秒`
          : t.shortfall > 0
            ? `有 ${n(t.shortfall)} 的使用找不到來源`
            : "—",
      };
    }),
  };
};
// GCD idle of one player in the selected window, leaving out gaps around the player's deaths.
const MAX_GAPS = 5;
const idleText = (player: number) => {
  const w = current.value;
  const row = w?.rows.find((r) => r.player === player);
  if (!w || !row) return undefined;
  const deaths = w.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  const idle = gcdIdle(row.skills, deaths, w.downtime);
  if (!idle) return undefined;
  const share = ((idle.idleMs / (idle.spanMs || 1)) * 100).toFixed(1);
  const skipped =
    idle.skipped > 0 ? `有 ${idle.skipped} 段中間有死亡，不計入。` : "";
  const length = idle.estimateMs ?? GCD_LOCK_MS;
  const gcd =
    idle.estimateMs === undefined
      ? `GCD 間隔不到 ${MIN_GCD_INTERVALS} 個，估不出 GCD 長度，用基礎 2.50 秒。`
      : `從 GCD 間隔估計這位玩家的 GCD 是 ${(idle.estimateMs / 1000).toFixed(2)} 秒。`;
  const down =
    idle.downtimeMs > 0
      ? `敵人都無法選取的 ${seconds(idle.downtimeMs)}已扣除。`
      : "";
  return {
    summary: `${gcd}估計空轉 ${seconds(idle.idleMs)}，占第一到最後一個 GCD 之間 ${elapsed(idle.spanMs)} 的 ${share}%，約等於少打 ${Math.floor(idle.idleMs / length)} 個 GCD。${skipped}${down}`,
    gaps: [...idle.gaps]
      .sort((a, b) => b.idleMs - a.idleMs)
      .slice(0, MAX_GAPS)
      .map(
        (g) =>
          `${elapsed(g.offsetMs)} 起空了 ${seconds(g.idleMs)}${g.long ? "，可能是轉場或不能施放的機制，無法確定" : ""}`,
      ),
  };
};
// Windows where too many abilities delayed the next GCD; the longest delays first.
const weaveText = (player: number) => {
  const w = current.value;
  const row = w?.rows.find((r) => r.player === player);
  if (!w || !row) return undefined;
  const deaths = w.deaths
    .filter((d) => d.player === player)
    .map((d) => d.offsetMs);
  const all = badWeaves(row.skills, deaths, w.downtime);
  const bad = all.filter((b) => !b.long);
  const long = all.length - bad.length;
  if (all.length === 0) return undefined;
  const delay = bad.reduce((sum, b) => sum + b.delayMs, 0);
  const longText =
    long > 0
      ? `另有 ${long} 處下一個 GCD 晚了 10 秒以上，比較可能是機制或轉場，不列入。`
      : "";
  return {
    summary: `${bad.length > 0 ? `有 ${bad.length} 處在兩個 GCD 之間插了太多能力技，下一個 GCD 合計晚了 ${seconds(delay)}。` : "沒有插入太多能力技而拖慢 GCD 的地方。"}${longText}`,
    list: [...bad]
      .sort((a, b) => b.delayMs - a.delayMs)
      .slice(0, MAX_GAPS)
      .map(
        (b) =>
          `${elapsed(b.fromMs)}：插了 ${b.weaves} 個（可插 ${b.allowed} 個），下一個 GCD 晚了 ${seconds(b.delayMs)}`,
      ),
  };
};
// Cooldowns of one player that sat ready, damage skills first; at most MAX_COOLDOWNS lines.
const MAX_COOLDOWNS = 8;
const cooldownText = (player: number) => {
  const w = current.value;
  const row = w?.rows.find((r) => r.player === player);
  if (!w || !row || w.durationMs === undefined) return [];
  return cooldownUses(
    row.skills,
    w.durationMs,
    mergeSpans(deadSpans(w, player), w.downtime),
  )
    .filter((u) => u.heldMs > 0)
    .sort((a, b) => Number(b.dealsDamage) - Number(a.dealsDamage))
    .slice(0, MAX_COOLDOWNS)
    .map((u) => {
      const longest = u.held.reduce((a, b) =>
        b[1] - b[0] > a[1] - a[0] ? b : a,
      );
      const charges = u.charges > 1 ? `，${u.charges} 次充能` : "";
      const early =
        u.early > 0
          ? `有 ${u.early} 次比資料表的冷卻早用，可能有縮短冷卻的效果，這項不確定。`
          : "";
      const base = u.levelCap
        ? ""
        : "冷卻與充能是 XIVAPI 的基礎數值，可能沒含等級特性。";
      const role = u.dealsDamage
        ? ""
        : "這個技能沒有造成傷害，可能是防禦或治療，留著用不一定是錯。";
      return {
        key: u.actionId,
        text: `${u.name}（冷卻 ${u.recastMs / 1000} 秒${charges}）：用了 ${u.uses} 次，最多可用 ${u.possible} 次；轉好後放著共 ${seconds(u.heldMs)}，最長一次從 ${elapsed(longest[0])} 起 ${seconds(longest[1] - longest[0])}。${early}${base}${role}`,
      };
    });
};
// The timeline, for jumping to an advised stretch.
const timeline = ref<InstanceType<typeof DamageTimeline>>();
const personRow = computed(() =>
  person.value === undefined
    ? undefined
    : current.value?.rows.find((r) => r.player === person.value),
);
// Opening a member keeps the window, timeline range and cursor; the timeline switches to that member's track.
const openPerson = async (player: number) => {
  person.value = player;
  timeline.value?.choose(player);
  await nextTick();
  document.getElementById("person")?.scrollIntoView({ block: "start" });
  document.getElementById("person")?.focus({ preventScroll: true });
};
const closePerson = async () => {
  const player = person.value;
  person.value = undefined;
  timeline.value?.choose("team");
  await nextTick();
  document.getElementById(`member-${player}`)?.focus();
};
// Another window keeps the member open when they are in it; the timeline resets its view, so choose again.
watch(
  () => current.value?.key,
  async () => {
    if (person.value === undefined) return;
    await nextTick();
    if (personRow.value === undefined) person.value = undefined;
    else timeline.value?.choose(person.value);
  },
);
const review = async (
  player: number | "team",
  a: { fromMs: number; toMs: number },
) => {
  timeline.value?.focus(player, a.fromMs, a.toMs);
  await nextTick();
  document.getElementById("timeline")?.scrollIntoView({ block: "start" });
  document.getElementById("timeline")?.focus({ preventScroll: true });
};
// Each advice in words: what and when, the basis, the likely effect and what to try next time.
const adviceText = (a: Advice) => {
  const end = current.value?.durationMs ?? 0;
  if (a.kind === "death") {
    const back =
      a.toMs < end
        ? `${seconds(a.scoreMs)}後復活`
        : `到場次結束都沒有復活（${seconds(a.scoreMs)}）`;
    return {
      what: `${elapsed(a.fromMs)} 死亡，${back}。${a.count > 1 ? `這場共死亡 ${a.count} 次，這是倒地最久的一次。` : ""}`,
      basis: "死亡到復活之間沒有任何輸出或治療。",
      next: "看死前經過，找出致死的傷害，下次提前減傷或避開。",
      uncertain: false,
    };
  }
  if (a.kind === "idle")
    return {
      what: `${elapsed(a.fromMs)} 起 GCD 空了 ${seconds(a.scoreMs)}。${a.weave ? `前一個 GCD 之後插了 ${a.weave.weaves} 個能力技（可插 ${a.weave.allowed} 個），可能是原因。` : ""}${a.count > 1 ? `這場共有 ${a.count} 段 2 秒以上的空轉，這是最長的一段。` : ""}`,
      basis:
        "相鄰兩個 GCD 的間隔扣掉估計的 GCD 長度；10 秒以上、可能是機制的空檔不列入。",
      next: "移動時改用瞬發技能，或提前走位，讓 GCD 不中斷。",
      uncertain: false,
    };
  const u = a.cooldown;
  const used = a.toMs < end ? "才用" : "，到場次結束都沒有再用";
  return {
    what: `${u?.name} 在 ${elapsed(a.fromMs)} 已轉好，放了 ${seconds(a.scoreMs)}${used}。全場用了 ${u?.uses} 次，最多可用 ${u?.possible} 次。`,
    basis:
      "冷卻轉好之後還沒用掉的時間；延遲不等於少用一次，如果是在等團隊增益，延後可能是對的。",
    next: "如果不是在等爆發，轉好就先用掉。",
    uncertain: (u?.early ?? 0) > 0 || !u?.levelCap,
  };
};
// One line per main event of the selected window.
const eventText = (e: WindowEvent) => {
  if (e.kind === "phase") return `第 ${e.phase} 階段開始`;
  if (e.kind === "downtime") return `敵人都無法選取，到 ${elapsed(e.toMs)}`;
  if (e.kind === "revive")
    return `${label(e.player)} 復活${e.raiser === undefined ? "" : `（由${label(e.raiser)}）`}`;
  const b = e.blow;
  const blow = b
    ? `，最後重擊可能是${b.source.kind === "none" ? "" : `${sourceText(b.source)}的`}${recapName(b)}（${number.format(b.damage)}${b.hp === undefined ? "" : `，當時 HP ${number.format(b.hp)}`}）`
    : "，死前 15 秒內沒有受到傷害的紀錄";
  return `${label(e.player)} 死亡${blow}`;
};
const eventSpan = (e: WindowEvent) => ({
  fromMs: e.offsetMs,
  toMs: e.kind === "downtime" ? e.toMs : e.offsetMs,
});
const deathKey = (i: number) => `${current.value?.key}:${i}`;
// A marker on the timeline opens that death's recap and brings it into view.
const showDeath = async (i: number) => {
  openDeath.value = deathKey(i);
  await nextTick();
  document.getElementById(`death-${i}`)?.scrollIntoView({ block: "nearest" });
};
const toggleDeath = (i: number) => {
  openDeath.value = openDeath.value === deathKey(i) ? undefined : deathKey(i);
};
const recapName = (e: RecapReport) =>
  e.kind === "dot"
    ? "持續傷害"
    : e.kind === "hot"
      ? "持續回復"
      : e.name || "（無名稱）";
// Statuses the player held just before the likely killing blow (else the death line).
const deathStatusText = (d: DeathReport) => {
  const row = current.value?.rows.find((r) => r.player === d.player);
  if (row === undefined) return undefined;
  const at = d.offsetMs + (killingBlow(d)?.offsetMs ?? 0);
  const list = statusesAt(
    row,
    at,
    mitigationNames(current.value?.rows ?? []),
  ).map((s) => `${s.name || "（無名稱）"}${s.mitigation ? "（減傷）" : ""}`);
  const when = killingBlow(d) ? "最後重擊前" : "死亡前";
  return list.length > 0
    ? `${when}身上的狀態：${list.join("、")}`
    : `${when}身上沒有狀態紀錄（不含幾乎整場都在的狀態）。`;
};
const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`;
// The logged HP is from before the line's effects, so damage at or above it can be the killing blow.
const lethal = (e: RecapReport) =>
  e.hp !== undefined && e.damage >= e.hp && e.damage > 0;
const hpText = (e: RecapReport) =>
  e.hp === undefined
    ? "—"
    : e.maxHp
      ? `${number.format(e.hp)}（${percent(e.hp / e.maxHp)}）`
      : number.format(e.hp);
// Party buffs keep their split column name, which adds the id when two share a name.
const effectName = (e: EffectUptime) =>
  current.value?.partyBuffs.find((c) => c.effectId === e.effectId)?.name ||
  e.name ||
  "（無名稱）";
const buffColumns = computed(() =>
  splitIds.value
    ? (current.value?.partyBuffs ?? []).map((c) => c.name)
    : (current.value?.mergedBuffs ?? []).map((c) => c.name),
);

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
    if (data.type === "error")
      patch(index, { state: "error", failure: data.message });
    else {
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
}
// The whole page accepts a dropped file; the button covers keyboard and touch.
const drop = (event: DragEvent) => {
  event.preventDefault();
  open(event.dataTransfer?.files);
};
const allow = (event: DragEvent) => event.preventDefault();
onMounted(() => {
  addEventListener("dragover", allow);
  addEventListener("drop", drop);
});
onBeforeUnmount(() => {
  stop();
  removeEventListener("dragover", allow);
  removeEventListener("drop", drop);
});
</script>
<template>
  <main>
    <div v-if="updateReady" class="update" role="status">
      有新版本可用。
      <button type="button" @click="updateSW(true)">重新載入</button>
      <button type="button" @click="updateReady = false">稍後</button>
    </div>
    <header>
      <Activity aria-hidden="true" />戰鬥復盤
      <small>檔案只在瀏覽器內讀取，不會上傳</small>
    </header>
    <section>
      <div class="top">
        <h1>團隊傷害</h1>
        <label class="button">
          {{ entries.length ? "加入 ACT 紀錄" : "選擇 ACT 紀錄" }}
          <input
            type="file"
            accept=".log,.txt"
            multiple
            @change="
              open(($event.target as HTMLInputElement).files);
              ($event.target as HTMLInputElement).value = '';
            "
          >
        </label>
      </div>
      <p v-if="entries.length === 0">
        把 ACT 的 Network 紀錄拖進這裡，或按上方按鈕選取；可以一次選多份。
      </p>
      <template v-else>
        <div class="scroll">
          <table class="files">
            <thead>
              <tr>
                <th>檔案</th>
                <th>狀態</th>
                <th>格式</th>
                <th>地區</th>
                <th>遊戲版本</th>
                <th>驗證</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="(e, i) in entries" :key="i">
                <th scope="row">
                  {{ e.file.name }}<br><small>{{ size(e.file.size) }}</small>
                </th>
                <td
                  data-label="狀態"
                  :role="e.state === 'error' ? 'alert' : undefined"
                >
                  {{ statusText(e) }}
                </td>
                <td data-label="格式">
                  {{ e.report ? formatText(e.header) : "—" }}
                </td>
                <td data-label="地區">
                  <select
                    v-if="e.report"
                    :value="e.region"
                    :aria-label="`${e.file.name} 的地區`"
                    @change="
                      patch(i, {
                        region: ($event.target as HTMLSelectElement).value,
                      })
                    "
                  >
                    <option value="">
                      依紀錄：{{ regionText(e.header?.region) }}
                    </option>
                    <option
                      v-for="(name, key) in regionNames"
                      :key="key"
                      :value="key"
                    >
                      {{ name }}
                    </option>
                  </select>
                </td>
                <td data-label="遊戲版本">
                  <input
                    v-if="e.report"
                    :value="e.version"
                    :aria-label="`${e.file.name} 的遊戲版本`"
                    placeholder="例如 7.3"
                    size="6"
                    @change="
                      patch(i, {
                        version: ($event.target as HTMLInputElement).value,
                      })
                    "
                  >
                </td>
                <td data-label="驗證">
                  {{ e.report ? supportText(e) : "—" }}
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="top">
          <p>
            地區依 ACT
            外掛的設定；外掛設定可能和實際伺服器不同，可以手動更正。紀錄裡沒有遊戲版本，請自行填寫。更正只在這次瀏覽有效，用來比對已驗證的組合（目前只有繁中
            7.3、外掛 3.0.3.7）；分析本身還不分版本。技能冷卻、充能、GCD
            與能力技分類取自 XIVAPI 與 xivanalysis
            的最新資料，未驗證的版本這些結果可能不準。
          </p>
          <label class="toggle">
            <input v-model="showNames" type="checkbox">
            顯示角色名稱
          </label>
          <button v-if="busy" type="button" @click="cancel">停止讀取</button>
          <button v-else type="button" @click="clear">清除全部</button>
        </div>
      </template>
      <p v-if="duplicates > 0">
        略過 {{ duplicates }} 個已經加入的檔案（名稱、大小與修改時間都相同）。
      </p>
      <p v-if="entries.length > 0 && !busy && groups.all.length === 0">
        這些紀錄裡沒有找到戰鬥場次。
      </p>
      <template v-if="groups.all.length > 0">
        <fieldset
          v-for="g in shownGroups"
          :key="g.windows[0]?.key"
          class="windows"
        >
          <legend>
            {{ g.zone?.name || "未知地區" }} · {{ groupTime(g.startMs) }}
            <template v-if="entries.length > 1">
              · 檔案 {{ (g.windows[0]?.file ?? 0) + 1 }}
            </template>
            <template v-if="g.clears || g.wipes">
              · 通關 {{ g.clears }} · 滅團 {{ g.wipes }}
            </template>
            <template v-if="g.bestWipe !== undefined">
              · 最佳 {{ remaining(g.bestWipe) }}
            </template>
          </legend>
          <button
            v-for="w in g.windows"
            :key="w.key"
            type="button"
            :aria-pressed="w.key === selected"
            :class="{ empty: w.status !== 'summary' }"
            @click="selected = w.key"
          >
            {{ w.index }}.
            {{ clock.format(w.startMs) }} ·
            {{ duration(w.durationMs) }}
            <span v-if="w.outcome === 'clear'" class="tag clear">通關</span>
            <span v-else-if="w.outcome === 'wipe'" class="tag wipe">{{
              w.progress
                ? `滅團 ${remaining(w.progress.hp / w.progress.maxHp)}`
                : "滅團"
            }}</span>
            <span v-if="w.status !== 'summary'" class="tag">{{
              w.status === "no-skill-data" ? "無傷害" : "無效"
            }}</span>
          </button>
        </fieldset>
        <button
          v-if="groups.idle.length > 0 && groups.active.length > 0"
          type="button"
          class="idle"
          :aria-expanded="showIdle"
          @click="showIdle = !showIdle"
        >
          {{ showIdle ? "隱藏" : "顯示" }}另外
          {{ groups.idle.length }} 個沒有傷害資料的時段
        </button>
        <template v-if="current?.status === 'summary'">
          <p aria-live="polite">
            <strong>{{ number.format(current.dps) }}</strong> DPS · 總傷害
            {{ number.format(current.damage) }}
            <template v-if="current.progress">
              <br>主要目標 {{ current.progress.name }}：剩
              {{ remaining(current.progress.hp / current.progress.maxHp) }} HP
            </template>
          </p>
          <section v-if="personRow" class="person" aria-labelledby="person">
            <h2 id="person" tabindex="-1">
              個人分析：{{ label(personRow.player) }}（{{
                personRow.abbreviation === "unknown"
                  ? "未知"
                  : personRow.abbreviation
              }}{{
                personRow.level !== undefined && personRow.level < 100
                  ? `，同步 ${personRow.level} 級`
                  : ""
              }}）
            </h2>
            <p>
              <button type="button" @click="closePerson">回團隊總覽</button>
            </p>
            <p>
              {{ number.format(personRow.dps) }} DPS · 傷害占比
              {{ (personRow.share * 100).toFixed(1) }}% · 死亡
              {{ deathCount(personRow.player) }} 次 · 承傷
              {{ number.format(personRow.taken) }}
              <template v-if="personRow.healing">
                · 治療 {{ number.format(personRow.healing) }}（溢補約
                {{ percent(personRow.overheal / personRow.healing) }}）
              </template>
            </p>
            <div class="detail">
              <h3>先回看這幾段</h3>
              <p v-if="playerAdvice(current, personRow.player).length === 0">
                這場沒有找到值得回看的死亡、GCD 空轉或冷卻延遲。
              </p>
              <ol v-else class="advice">
                <li
                  v-for="a in playerAdvice(current, personRow.player)"
                  :key="a.kind"
                >
                  <p>
                    <strong>{{ adviceText(a).what }}</strong>
                    <template v-if="adviceText(a).uncertain">
                      有比資料表早用的紀錄或只有基礎數值，這項不確定。
                    </template>
                  </p>
                  <p>依據：{{ adviceText(a).basis }}</p>
                  <p>下次可試：{{ adviceText(a).next }}</p>
                  <p class="actions">
                    <button type="button" @click="review(personRow.player, a)">
                      在時間軸上看 {{ elapsed(a.fromMs) }}–{{ elapsed(a.toMs) }}
                    </button>
                    <button
                      v-if="a.deathIndex !== undefined"
                      type="button"
                      @click="showDeath(a.deathIndex)"
                    >
                      看死前經過
                    </button>
                  </p>
                </li>
              </ol>
              <h3>GCD 空轉</h3>
              <p v-if="!idleText(personRow.player)">
                這場這位玩家的 GCD
                不到兩次，或施放的技能不在技能資料表中，無法估算。
              </p>
              <template v-else>
                <p>{{ idleText(personRow.player)?.summary }}</p>
                <ul v-if="idleText(personRow.player)?.gaps.length">
                  <li v-for="g in idleText(personRow.player)?.gaps" :key="g">
                    {{ g }}
                  </li>
                </ul>
                <p>
                  依據：相鄰兩個 GCD 的間隔扣掉這位玩家估計的 GCD
                  長度（較短的技能依比例縮短）。估計方法和 xivanalysis
                  相同：把間隔以 45
                  毫秒分組，取最常見的一組與前後各兩組的加權平均，四捨五入到
                  0.01 秒，限制在 1.50 到 2.50
                  秒之間。詠唱技能從自己的讀條開始算。整場都在加速狀態、或常常延後施放時，估計值會有偏差。
                </p>
                <p>下次可試：移動時改用瞬發技能，或提前走位，讓 GCD 不中斷。</p>
              </template>
              <h3>插入能力技</h3>
              <p v-if="!weaveText(personRow.player)">
                沒有發現插入太多能力技、拖慢下一個 GCD 的地方。
              </p>
              <template v-else>
                <p>{{ weaveText(personRow.player)?.summary }}</p>
                <ul>
                  <li v-for="g in weaveText(personRow.player)?.list" :key="g">
                    {{ g }}
                  </li>
                </ul>
                <p>
                  依據：照 xivanalysis 的規則，GCD 詠唱不到 1 秒可插 2
                  個能力技，1 到 2.5 秒可插 1 個，2.5 秒以上不能插；GCD 冷卻短於
                  1.8 秒時再少 1 個。超過可插數量、而且下一個 GCD 比這個 GCD
                  的冷卻晚開始，才算一次。敵人都無法選取的時段與死亡前後不算；藥水等道具不在技能資料表中，不計入。
                </p>
                <p>
                  下次可試：讀條技能之後少插能力技，把能力技移到瞬發 GCD 之後。
                </p>
              </template>
              <h3>冷卻延遲</h3>
              <p v-if="cooldownText(personRow.player).length === 0">
                這場沒有冷卻 20 秒以上、轉好後沒馬上用的技能。
              </p>
              <template v-else>
                <ul>
                  <li v-for="c in cooldownText(personRow.player)" :key="c.key">
                    {{ c.text }}
                  </li>
                </ul>
                <p>
                  依據：假設開場時每個技能都已轉好、充能全滿，冷卻轉好（充能滿）之後還沒用掉的時間算延遲，死亡到復活之間、敵人都無法選取的時段也不算。最多可用次數是充能數加上場次長度除以冷卻；延遲不等於少用一次，兩者要一起看。
                </p>
                <p>
                  冷卻與充能取自 xivanalysis
                  整理的滿等數值，少數與遊戲資料不符的改用遊戲資料；共用充能的技能合併計算。遊戲說明裡寫明的縮短冷卻（例如機工士的
                  烈焰彈、戰士的裂石飛環）已算進去；其他還沒收錄的縮短效果會讓技能「比資料表早用」，這類技能會標成不確定。
                </p>
                <p>
                  下次可試：轉好就先用掉一層，或把它排進固定的爆發時間，不要等到下一次爆發才一起用。
                </p>
              </template>
              <h3>職業量譜</h3>
              <template v-if="gaugeRows(personRow.player)">
                <div
                  v-if="gaugeRows(personRow.player)?.rows.length"
                  class="scroll"
                >
                  <table class="skills">
                    <thead>
                      <tr>
                        <th>量譜</th>
                        <th>產生</th>
                        <th>使用</th>
                        <th>溢出</th>
                        <th>溢出時間</th>
                        <th>備註</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="g in gaugeRows(personRow.player)?.rows"
                        :key="g.key"
                      >
                        <td>{{ g.name }}</td>
                        <td>{{ g.generated }}</td>
                        <td>{{ g.spent }}</td>
                        <td>{{ g.wasted }}</td>
                        <td>{{ g.when }}</td>
                        <td>{{ g.note }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p v-if="gaugeRows(personRow.player)?.missing">
                  {{ gaugeRows(personRow.player)?.missing }}
                </p>
                <p>
                  依據：紀錄裡沒有量譜數值，這裡用施放推算。規則取自 xivanalysis
                  的 100
                  級量譜模組：連擊要接上才算、要命中才算的技能沒打到就不算，死亡時量譜歸零，每場從
                  0
                  開始（白魔與賢者的計時資源依遊戲規則）。「找不到來源」多半是開怪前累積的量；同步等級的副本規則不同，數字不準。
                </p>
                <p>
                  下次可試：快滿的時候先用掉一次，別讓下一個產生量譜的技能溢出。
                </p>
              </template>
              <p v-else>
                這個職業沒有收錄量譜規則（職業不明，或是轉職前的基本職業）。
              </p>
              <h3>減傷與防禦技能</h3>
              <p
                v-if="
                  defensiveUses(
                    personRow.abbreviation,
                    personRow.skills,
                    current.durationMs ?? 0,
                  ).length === 0
                "
              >
                這個職業沒有在清單中的防禦技能。
              </p>
              <template v-else>
                <div class="scroll">
                  <table class="skills">
                    <thead>
                      <tr>
                        <th>技能</th>
                        <th>用了</th>
                        <th>最多可用</th>
                        <th>使用時間</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="d in defensiveUses(
                          personRow.abbreviation,
                          personRow.skills,
                          current.durationMs ?? 0,
                        )"
                        :key="d.actionId"
                      >
                        <td>
                          <GameIcon :src="actionIcon(d.actionId)" />{{ d.name }}
                        </td>
                        <td>{{ d.uses }}</td>
                        <td>{{ d.possible ?? "—" }}</td>
                        <td>
                          {{ d.times.map((t) => elapsed(t)).join("、") || "—" }}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                </div>
                <p>
                  依據：清單照 xivanalysis 的 Defensives
                  模組（職業技能加上職能技能），最多可用次數是充能數加上場次長度除以滿等冷卻；共用冷卻的技能分開列，次數會重疊。沒用過的技能顯示英文名稱，因為紀錄裡只有用過的技能名稱。
                </p>
                <p>
                  這是用量，不是對錯：減傷要看當時有沒有大傷害。下次可試：對照主要事件與死前經過，把減傷排在大傷害之前。
                </p>
              </template>
              <h3>技能</h3>
              <p v-if="personRow.skills.length === 0">
                這場沒有這位玩家施放技能的紀錄（可能在隊伍名單中但沒有出手）。
              </p>
              <div v-else class="scroll">
                <table class="skills">
                  <thead>
                    <tr>
                      <th>技能</th>
                      <th>類型</th>
                      <th>基礎冷卻</th>
                      <th>次數</th>
                      <th>傷害</th>
                      <th>占比</th>
                      <th>治療</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="k in personRow.skills"
                      :key="`${k.pet}:${k.actionId}`"
                    >
                      <td>
                        <GameIcon
                          :src="k.pet ? undefined : actionIcon(k.actionId)"
                        />{{ k.name || "（無名稱）"
                        }}<template v-if="k.pet">（寵物）</template>
                      </td>
                      <td>{{ kindText[k.kind] }}</td>
                      <td>{{ recastText(k) }}</td>
                      <td>{{ k.casts }}</td>
                      <td>
                        {{ k.damage ? number.format(k.damage) : "—" }}
                      </td>
                      <td>
                        {{
                          k.damage && personRow.damage
                            ? `${((k.damage / personRow.damage) * 100).toFixed(1)}%`
                            : "—"
                        }}
                      </td>
                      <td>
                        {{ k.heal ? number.format(k.heal) : "—" }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
              <h3>狀態覆蓋率</h3>
              <p v-if="personRow.effects.length === 0">
                這場沒有這位玩家的狀態紀錄（紀錄裡沒有以這位玩家為對象的狀態行
                26／30）。
              </p>
              <ul v-else>
                <li
                  v-for="e in personRow.effects"
                  :key="e.effectId"
                  :class="{ party: e.party }"
                >
                  <span>{{ effectName(e) }}</span>
                  <span>{{ percent(e.share) }}</span>
                </li>
              </ul>
            </div>
          </section>
          <template v-else>
            <label
              v-if="current.partyBuffs.length !== current.mergedBuffs.length"
              class="toggle"
            >
              <input v-model="splitIds" type="checkbox">
              團隊增益依原始 ID 分欄（自身與隊伍分開）
            </label>
            <div class="scroll">
              <table class="members">
                <thead>
                  <tr>
                    <th>成員</th>
                    <th>職業</th>
                    <th>傷害占比</th>
                    <th>DPS</th>
                    <th>承傷</th>
                    <th>治療</th>
                    <th>溢補（估）</th>
                    <th>死亡</th>
                    <th v-for="(name, i) in buffColumns" :key="i" class="buff">
                      {{ name }}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <template v-for="row in current.rows" :key="row.player">
                    <tr>
                      <th scope="row">
                        <button
                          :id="`member-${row.player}`"
                          type="button"
                          class="player"
                          @click="openPerson(row.player)"
                        >
                          {{ label(row.player) }}
                        </button>
                      </th>
                      <td class="job">
                        <GameIcon :src="jobIcon(row.abbreviation)" />{{
                          row.abbreviation === "unknown"
                            ? "未知"
                            : row.abbreviation
                        }}
                      </td>
                      <td>
                        <div class="bar">
                          <span
                            :style="{ width: `${row.share * 100}%` }"
                          ></span>
                        </div>
                        <span class="share"
                          >{{ (row.share * 100).toFixed(1) }}%</span
                        >
                      </td>
                      <td>{{ number.format(row.dps) }}</td>
                      <td>{{ row.taken ? number.format(row.taken) : "—" }}</td>
                      <td>
                        {{ row.healing ? number.format(row.healing) : "—" }}
                      </td>
                      <td>
                        {{
                          row.healing
                            ? percent(row.overheal / row.healing)
                            : "—"
                        }}
                      </td>
                      <td>{{ deathCount(row.player) || "—" }}</td>
                      <td
                        v-for="(b, i) in splitIds ? row.buffs : row.mergedBuffs"
                        :key="i"
                        class="buff"
                      >
                        {{ b > 0 ? percent(b) : "—" }}
                      </td>
                    </tr>
                  </template>
                </tbody>
              </table>
            </div>
            <p v-if="current.partyBuffs.length > 0">
              右側欄是團隊增益的覆蓋率；點選成員進入個人分析：建議、GCD
              空轉、插入能力技、冷卻、減傷、技能與狀態。
            </p>
            <p v-else>
              這場沒有團隊增益；點選成員進入個人分析：建議、GCD
              空轉、插入能力技、冷卻、減傷、技能與狀態。
            </p>
            <h2>主要事件</h2>
            <p v-if="windowEvents(current).length === 0">
              這場沒有死亡、復活或敵人都無法選取的時段，只有一個階段。
            </p>
            <ol v-else class="events">
              <li v-for="(e, i) in windowEvents(current)" :key="i">
                <button
                  type="button"
                  class="time"
                  :aria-label="`在時間軸上看 ${elapsed(e.offsetMs)}`"
                  @click="review('team', eventSpan(e))"
                >
                  {{ elapsed(e.offsetMs) }}
                </button>
                <span>{{ eventText(e) }}</span>
                <button
                  v-if="e.kind === 'death'"
                  type="button"
                  class="time"
                  @click="showDeath(e.deathIndex)"
                >
                  死前經過
                </button>
              </li>
            </ol>
            <p v-if="windowEvents(current).some((e) => e.kind === 'phase')">
              階段以敵人都無法選取的時段切分（ACT 34
              行，名牌隱藏）；沒有轉場的戰鬥只有一個階段。
            </p>
          </template>
          <h2 id="timeline" tabindex="-1">時間軸</h2>
          <DamageTimeline
            ref="timeline"
            :window="current"
            :label="label"
            @death="showDeath"
          />
          <p v-if="current.hot > 0">
            持續回復（HoT）共 {{ number.format(current.hot) }}：ACT
            把同一位玩家身上所有 HoT
            合成一筆，無法分給個別治療者，所以不算在治療欄。
          </p>
          <h2>死亡</h2>
          <p v-if="current.deaths.length === 0">這場沒有玩家死亡。</p>
          <ol v-else class="deaths">
            <li v-for="(d, i) in current.deaths" :id="`death-${i}`" :key="i">
              <div class="death">
                <span class="time">{{ elapsed(d.offsetMs) }}</span>
                <span>{{ label(d.player) }}（{{ jobOf(d.player) }}）</span>
                <span class="source">來源：{{ sourceText(d.source) }}</span>
                <span v-if="d.afterEnd" class="tag">結束後</span>
                <span v-if="reviveText(i)" class="revived">{{
                  reviveText(i)
                }}</span>
                <button
                  type="button"
                  class="player"
                  :aria-expanded="openDeath === deathKey(i)"
                  @click="toggleDeath(i)"
                >
                  死前經過
                </button>
              </div>
              <template v-if="openDeath === deathKey(i)">
                <p v-if="deathStatusText(d)">{{ deathStatusText(d) }}</p>
                <p v-if="d.recap.length === 0">
                  死前 15 秒內沒有這位玩家受到傷害或治療的紀錄。
                </p>
                <div v-else class="scroll">
                  <table class="recap">
                    <thead>
                      <tr>
                        <th>距死亡</th>
                        <th>技能</th>
                        <th>來源</th>
                        <th>數值</th>
                        <th>命中前 HP</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr
                        v-for="(e, j) in d.recap"
                        :key="j"
                        :class="{ lethal: lethal(e) }"
                      >
                        <td>{{ seconds(e.offsetMs) }}</td>
                        <td>{{ recapName(e) }}</td>
                        <td>{{ sourceText(e.source) }}</td>
                        <td>
                          <span v-if="e.damage > 0" class="damage"
                            >−{{ number.format(e.damage) }}</span
                          >
                          <span v-if="e.heal > 0" class="heal"
                            >+{{ number.format(e.heal) }}</span
                          >
                          <span v-if="lethal(e)" class="tag">≥ HP</span>
                        </td>
                        <td>{{ hpText(e) }}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              </template>
            </li>
          </ol>
        </template>
        <p v-else-if="current?.status === 'no-skill-data'">
          這場沒有任何玩家造成傷害的紀錄（紀錄裡沒有玩家的傷害行
          21／22，例如過場或沒有出手的時段）。
        </p>
        <p v-else>這場缺少有效的開始或結束時間，無法計算 DPS。</p>
      </template>
    </section>
    <footer>
      開過一次之後，這個頁面可以離線使用。DPS 以 ACT
      記錄的進出戰鬥時間為分母，結束後 500
      毫秒內記錄的傷害仍算入該場。職業縮寫與團隊增益清單取自 cactbot。
      場次依進入地區的時段分組；通關與滅團取自 ACT
      記下的副本勝利與淡出／淡入訊號（cactbot LogGuide 第 33
      行），沒有訊號的場次（例如野外或小怪）不標示。
      主要目標是場次內被打過、最大 HP 最高的敵人；剩餘 HP 取它最後一次被打時 ACT
      記下的值（該擊生效前）。
      覆蓋率是狀態在場次時間內的占比，狀態最長只算到持續時間結束。
      承傷是敵方技能與持續傷害造成的傷害；治療是技能的直接治療量（含溢補，寵物算給主人）。
      溢補是估計值：每次治療超過目標當下缺血量（ACT 在該行記下的最大 HP 減目前
      HP）的部分，未計同時發生的傷害與護盾。
      復活是遊戲在玩家起身時給的「生還」狀態（26 行
      1A2），施放者取死後最後一次「復活」狀態（94）的來源；
      沒有記到的（例如極限技）只寫復活時間。死亡時間是 ACT
      的死亡紀錄時間，通常比致命一擊晚 2–4 秒；場次結束後 5
      秒內的死亡仍算入該場，標為「結束後」。死前經過列出死亡前 15 秒內（最多 30
      筆）這位玩家受到的傷害與治療；HP 是 ACT 在該行記下的數值，效果生效之前。
      <p>
        職業與技能圖示直接從 XIVAPI
        載入（只送出圖示路徑，不送出紀錄內容），看過的會留在瀏覽器快取；離線時沒看過的圖示只顯示文字。
      </p>
      <p lang="en">
        Job and action icons and action data via XIVAPI. FINAL FANTASY is a
        registered trademark of Square Enix Holdings Co., Ltd. © SQUARE ENIX
      </p>
    </footer>
  </main>
</template>
<style scoped>
:global(body) {
  margin: 0;
  background: #101419;
  color: #eef4f6;
  font:
    16px / 1.6 system-ui,
    sans-serif;
  font-variant-numeric: tabular-nums;
}
main {
  --accent: #77e3ca;
  --muted: #afbac4;
  --line: #303b44;
  max-width: 780px;
  margin: auto;
  padding: 5vh 4vw;
}
header,
.top,
.windows {
  display: flex;
  align-items: center;
  gap: 8px;
}
header {
  color: var(--accent);
  font-weight: 700;
  white-space: nowrap;
}
small {
  margin-left: auto;
  color: var(--muted);
  white-space: normal;
  text-align: right;
}
section {
  margin: 6vh 0 20px;
  padding: clamp(12px, 4vw, 40px);
  background: #191f26;
  border-radius: 16px;
}
.top {
  justify-content: space-between;
  flex-wrap: wrap;
}
h1 {
  font-size: 22px;
  margin: 0;
}
button,
.button {
  display: inline-flex;
  align-items: center;
  background: transparent;
  color: var(--muted);
  border: 1px solid var(--line);
  border-radius: 8px;
  padding: 0 12px;
  min-height: 44px;
  cursor: pointer;
  font: inherit;
}
select,
input:not([type]) {
  min-height: 36px;
  background: #101419;
  color: inherit;
  border: 1px solid var(--line);
  border-radius: 6px;
  font: inherit;
}
.button:focus-within {
  outline: 2px solid var(--accent);
}
input[type="file"] {
  position: absolute;
  opacity: 0;
  width: 1px;
}
.windows {
  flex-wrap: wrap;
  margin: 20px 0;
  padding: 0;
  border: 0;
}
legend {
  color: var(--muted);
  font-size: 14px;
  margin-bottom: 8px;
}
button.empty {
  border-style: dashed;
  opacity: 0.6;
}
.tag {
  margin-left: 6px;
  font-size: 12px;
}
.revived {
  color: #7ee0a8;
  font-size: 14px;
}
.tag.clear {
  color: var(--accent);
}
.tag.wipe {
  color: #ff9b8f;
}
button[aria-pressed="true"] .tag {
  color: inherit;
}
.windows + .windows {
  margin-top: 0;
}
button.idle {
  margin-bottom: 20px;
  font-size: 14px;
}
.share {
  display: inline-block;
  min-width: 6ch;
}
button[aria-pressed="true"] {
  color: #101419;
  background: var(--accent);
}
p,
footer,
thead {
  color: var(--muted);
  font-size: 14px;
}
strong {
  color: white;
  font-size: clamp(28px, 5vw, 42px);
}
table {
  width: 100%;
  border-collapse: collapse;
  text-align: right;
  white-space: nowrap;
}
td,
th {
  padding: 14px 0;
  border-top: 1px solid var(--line);
}
td + td,
th + th {
  padding-left: 12px;
}
th:first-child {
  text-align: left;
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
.files {
  margin-top: 16px;
  font-size: 14px;
}
.files th,
.files td {
  text-align: left;
  vertical-align: top;
  white-space: normal;
}
.files th[scope="row"] {
  min-width: 11em;
  overflow-wrap: anywhere;
}
.files small {
  margin: 0;
  text-align: left;
}
.bar {
  display: inline-block;
  vertical-align: middle;
  width: clamp(34px, 18vw, 200px);
  margin-right: 8px;
  background: var(--line);
  border-radius: 3px;
  overflow: hidden;
}
.bar span {
  display: block;
  height: 7px;
  background: var(--accent);
}
.scroll {
  overflow-x: auto;
  container-type: inline-size;
}
.detail table {
  white-space: nowrap;
}
.members tbody th[scope="row"] {
  position: sticky;
  inset-inline-start: 0;
  z-index: 1;
  background: #191f26;
}
@container (width < 480px) {
  .files,
  .files tbody,
  .files tr,
  .files th,
  .files td {
    display: block;
  }
  .files thead {
    display: none;
  }
  .files tr {
    padding: 8px 0;
    border-top: 1px solid var(--line);
  }
  .files th,
  .files td {
    padding: 2px 0;
    border: 0;
  }
  .files td + td {
    padding-left: 0;
  }
  .files td::before {
    content: attr(data-label) "：";
    color: var(--muted);
  }
}
.toggle {
  display: inline-flex;
  gap: 8px;
  align-items: center;
  min-height: 32px;
  color: var(--muted);
  cursor: pointer;
}
.toggle input {
  accent-color: var(--accent);
}
button.player {
  min-height: 32px;
  padding: 0 8px;
  color: inherit;
}
button.player[aria-expanded="true"] {
  border-color: var(--accent);
}
.detail h3 {
  margin: 8px 0 4px;
  font-size: 14px;
}
.detail ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 4px 16px;
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
  color: var(--muted);
}
.detail li {
  display: flex;
  justify-content: space-between;
  gap: 8px;
}
.detail li.party {
  color: var(--accent);
}
ol.advice {
  margin: 0;
  padding-left: 24px;
  font-size: 14px;
}
.advice > li {
  display: list-item;
  margin-bottom: 12px;
}
.advice p {
  margin: 2px 0;
}
.events {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
.events li {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: baseline;
  padding: 4px 0;
  border-top: 1px solid var(--line);
}
.events button.time {
  min-height: 28px;
  padding: 0 8px;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
.advice strong {
  font-size: inherit;
}
.advice .actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 6px;
}
.advice button {
  min-height: 32px;
  padding: 0 10px;
  color: inherit;
}
h2 {
  font-size: 18px;
  margin: 24px 0 8px;
}
.deaths {
  margin: 0;
  padding: 0;
  list-style: none;
  font-size: 14px;
}
.deaths li {
  padding: 8px 0;
  border-top: 1px solid var(--line);
}
.death {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 12px;
}
.death button {
  margin-left: auto;
}
.recap {
  margin-top: 8px;
  font-size: 13px;
}
.recap td,
.recap th {
  padding: 6px 0;
}
.recap td + td,
.recap th + th {
  padding-left: 12px;
}
.recap td:nth-child(2),
.recap td:nth-child(3),
.recap th:nth-child(2),
.recap th:nth-child(3) {
  text-align: left;
}
.recap .damage {
  color: #ff9b8f;
}
.recap .heal {
  color: var(--accent);
}
.recap tr.lethal td {
  color: white;
  font-weight: 600;
}
.deaths .time {
  min-width: 6ch;
  color: var(--accent);
}
.deaths .source {
  color: var(--muted);
}
.skills {
  margin-bottom: 12px;
  font-size: 13px;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td {
  padding: 4px 0;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills th {
  padding: 4px 0;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td + td {
  padding-left: 12px;
  text-align: right;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills th + th {
  padding-left: 12px;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td:first-child {
  text-align: left;
  white-space: normal;
}
.skills th:first-child {
  text-align: left;
  white-space: normal;
}
/* biome-ignore lint/style/noDescendingSpecificity: a separate table from .recap and .files */
.skills td:nth-child(2),
.skills th:nth-child(2) {
  text-align: left;
}
@media (max-width: 480px) {
  table {
    font-size: 14px;
  }
  .bar {
    width: 12vw;
  }
}
</style>
