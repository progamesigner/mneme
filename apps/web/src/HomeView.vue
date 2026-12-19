<script setup lang="ts">
import type { LogHeader } from "@review/source-act";
import { useI18n } from "vue-i18n";
import type { Entry } from "./entry";
import { REGIONS } from "./entry";
import { useFormat } from "./format";
import SavedList from "./SavedList.vue";
import type { SavedMeta } from "./saved";
import { OTHER_VERSION, supportOf, VERIFIED, VERSIONS } from "./support";
import BrandMark from "./ui/BrandMark.vue";
import ContentCard from "./ui/ContentCard.vue";
import InfoTip from "./ui/InfoTip.vue";
import ProgressRing from "./ui/ProgressRing.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";
import SectionTitle from "./ui/SectionTitle.vue";
import StaleMark from "./ui/StaleMark.vue";

// The home page: brand, drop zone and the chosen logs in the first screen; what Mneme does, what is verified and
// how the numbers are made below it.
defineProps<{
  entries: readonly Entry[];
  busy: boolean;
  duplicates: number;
  windows: number;
  saved: readonly SavedMeta[];
  savedStatus: "loading" | "ready" | "unavailable" | "blocked" | "closed";
  savedProblem: "failed" | undefined;
}>();
const emit = defineEmits<{
  open: [files: FileList | null];
  patch: [index: number, change: Partial<Entry>];
  cancel: [];
  clear: [];
  report: [file?: number];
  openSaved: [id: string];
  deleteSaved: [id: string];
  deleteAllSaved: [];
  sample: [];
}>();
const { t } = useI18n();
const { list, size, when } = useFormat();

const FEATURES = [
  "group",
  "key",
  "timeline",
  "death",
  "person",
  "local",
] as const;
const METHODS = [
  "fights",
  "dps",
  "metrics",
  "healing",
  "deaths",
  "statuses",
  "data",
] as const;

const regionText = (region: string | undefined) =>
  region === undefined
    ? t("notRecorded")
    : REGIONS.includes(region)
      ? t(`region.${region}`)
      : region;
const support = (e: Entry) => supportOf(e.header, e.region, e.version);
const supportText = (e: Entry) => {
  const s = support(e);
  return s.verified
    ? t("support.verified", {
        region: regionText(s.region),
        version: s.version,
      })
    : t("support.unverified", {
        list: list(s.missing.map((m) => t(`support.${m}`))),
      });
};
// Summarized windows of one file, and windows without damage data (towns, fields).
const fightsIn = (e: Entry) =>
  e.report?.windows.filter((w) => w.status === "summary").length ?? 0;
const statusText = (e: Entry) => {
  if (e.state === "waiting") return t("file.waiting");
  const n = fightsIn(e);
  if (e.state === "reading")
    return t(
      "file.reading",
      { p: Math.floor((e.read / (e.file.size || 1)) * 100), n },
      n,
    );
  if (e.state === "error")
    return e.failureKind
      ? t(`file.${e.failureKind}`)
      : t("file.error", { reason: e.failure });
  if (e.report === undefined) return t("file.notAct");
  if (e.partial) return t("file.stopped", { n }, n);
  return t("file.fights", { n }, n);
};
// Whether the finished report is kept in this browser, or when it was read for one opened from it.
const keptText = (e: Entry) =>
  e.sample
    ? t("kept.sample")
    : e.savedAt !== undefined
      ? t("kept.opened", { when: when(e.savedAt) })
      : e.kept
        ? t(`kept.${e.kept}`)
        : "";
const tone = (e: Entry) =>
  e.state === "error" || (e.state === "done" && !e.report)
    ? "bad"
    : e.state === "done" && !e.partial
      ? "good"
      : "accent";
const plugin = (header: LogHeader | undefined) =>
  header?.plugin === undefined
    ? t("file.noPlugin")
    : t("file.plugin", { version: header.plugin });
const pick = (event: Event) => {
  const input = event.target as HTMLInputElement;
  emit("open", input.files);
  input.value = "";
};
const change = (i: number, key: "region" | "version", event: Event) =>
  emit("patch", i, { [key]: (event.target as HTMLSelectElement).value });
</script>

<template>
  <div class="home">
    <section class="first" aria-labelledby="home-title">
      <h1 id="home-title" class="visually-hidden">Mneme</h1>
      <div class="brand"><BrandMark hero /></div>
      <div class="drop">
        <svg aria-hidden="true" width="36" height="36" viewBox="0 0 24 24">
          <path d="M12 15V3M7 8l5-5 5 5" />
          <path d="M4 15v4a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-4" />
        </svg>
        <p class="drop-title">{{ t("files.drop") }}</p>
        <p class="lock">
          <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24">
            <rect x="5" y="11" width="14" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
          </svg>
          {{ t("files.lock") }}
        </p>
        <div class="actions">
          <label class="btn primary pick">
            {{ entries.length ? t("files.add") : t("files.choose") }}
            <input type="file" accept=".log,.txt" multiple @change="pick">
          </label>
          <button type="button" class="btn pick" @click="emit('sample')">
            {{ t("files.sample") }}
          </button>
        </div>
        <p class="hint">{{ t("files.sampleNote") }}</p>
      </div>
      <p v-if="duplicates > 0" class="note" role="status">
        {{ t("files.duplicates", { n: duplicates }, duplicates) }}
      </p>
      <template v-if="entries.length > 0">
        <div class="toolbar">
          <h2 id="files-title">
            {{ t("files.heading") }}
            <span class="count">{{ entries.length }}</span>
          </h2>
          <span class="grow"></span>
          <button v-if="busy" type="button" class="btn" @click="emit('cancel')">
            {{ t("files.stop") }}
          </button>
          <button v-else type="button" class="btn" @click="emit('clear')">
            {{ t("files.clear") }}
          </button>
          <button
            type="button"
            class="btn primary"
            :disabled="windows === 0"
            @click="emit('report')"
          >
            {{ t("files.open") }}
          </button>
        </div>
        <ContentCard flush tag="div">
          <ScrollRegion :label="t('files.heading')">
            <table class="data files">
              <thead>
                <tr>
                  <th scope="col">{{ t("files.file") }}</th>
                  <th scope="col">{{ t("files.state") }}</th>
                  <th scope="col">{{ t("files.region") }}</th>
                  <th scope="col">{{ t("files.version") }}</th>
                  <th scope="col">{{ t("files.support") }}</th>
                  <th scope="col">
                    <span class="visually-hidden">{{
                      t("files.actions")
                    }}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(e, i) in entries" :key="i">
                  <th scope="row">
                    <span class="name">{{ e.file.name }}</span>
                    <small
                      >{{ size(e.file.size)
                      }}<template v-if="e.report"
                        >・{{ plugin(e.header) }}</template
                      ></small
                    >
                  </th>
                  <td :role="e.state === 'error' ? 'alert' : undefined">
                    <span class="state">
                      <ProgressRing
                        :value="e.state === 'waiting' ? 0 : e.read"
                        :max="e.file.size || 1"
                        :label="t('files.progressOf', { file: e.file.name })"
                        :tone="tone(e)"
                        :size="20"
                      />
                      {{ statusText(e) }}
                    </span>
                    <small class="kept" role="status">{{ keptText(e) }}</small>
                    <StaleMark :file="i" />
                  </td>
                  <td>
                    <select
                      v-if="e.report"
                      class="compact"
                      :value="e.region || e.header?.region || ''"
                      :aria-label="t('files.regionOf', { file: e.file.name })"
                      @change="change(i, 'region', $event)"
                    >
                      <option v-if="!e.header?.region" value="">
                        {{ t("notRecorded") }}
                      </option>
                      <option v-for="key in REGIONS" :key="key" :value="key">
                        {{ regionText(key) }}
                      </option>
                    </select>
                  </td>
                  <td>
                    <select
                      v-if="e.report"
                      class="compact"
                      :value="e.version"
                      :aria-label="t('files.versionOf', { file: e.file.name })"
                      @change="change(i, 'version', $event)"
                    >
                      <option value="">{{ t("files.pickVersion") }}</option>
                      <option v-for="v in VERSIONS" :key="v" :value="v">
                        {{ v }}
                      </option>
                      <option :value="OTHER_VERSION">
                        {{ t("files.otherVersion") }}
                      </option>
                    </select>
                  </td>
                  <td>
                    <InfoTip
                      v-if="e.report"
                      :label="
                        t('files.supportOf', {
                          file: e.file.name,
                          state: supportText(e),
                        })
                      "
                    >
                      <template #trigger>
                        <span
                          class="verify"
                          :class="support(e).verified ? 'good' : 'warn'"
                          aria-hidden="true"
                          >{{
                            support(e).verified ? "✓" : "!"
                          }}</span
                        >
                      </template>
                      <strong>{{ supportText(e) }}</strong>
                      <br>
                      {{ t("files.supportNote") }}
                    </InfoTip>
                  </td>
                  <td class="num">
                    <button
                      type="button"
                      class="btn small"
                      :disabled="fightsIn(e) === 0"
                      :aria-label="t('files.viewOf', { file: e.file.name })"
                      @click="emit('report', i)"
                    >
                      {{ t("files.view") }}
                    </button>
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
        </ContentCard>
        <p v-if="!busy && windows === 0" class="note">
          {{ t("files.noWindows") }}
        </p>
      </template>
      <SavedList
        :saved="saved"
        :status="savedStatus"
        :problem="savedProblem"
        :busy="busy"
        @open="emit('openSaved', $event)"
        @delete="emit('deleteSaved', $event)"
        @delete-all="emit('deleteAllSaved')"
      />
      <slot name="shares" />
    </section>

    <section class="block" aria-labelledby="features-title">
      <SectionTitle id="features-title" :title="t('home.features')" />
      <ul class="features">
        <li v-for="k in FEATURES" :key="k">
          <h3>{{ t(`feature.${k}.title`) }}</h3>
          <p>{{ t(`feature.${k}.text`) }}</p>
        </li>
      </ul>
    </section>

    <section class="block" aria-labelledby="support-title">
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

    <section class="block" aria-labelledby="method-title">
      <SectionTitle id="method-title" :title="t('home.method')" />
      <div class="methods">
        <details v-for="k in METHODS" :key="k" class="method">
          <summary>{{ t(`method.${k}.title`) }}</summary>
          <p>{{ t(`method.${k}.text`) }}</p>
        </details>
      </div>
    </section>
  </div>
</template>

<style scoped>
.home {
  display: grid;
  gap: 56px;
}
/* The first screen: everything needed to start, centered between the bar and the fold. */
/* A fixed top offset, not vertical centering: the file table then grows below the drop zone
   instead of pushing the brand and the drop zone up when the first file arrives. */
.first {
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  gap: 20px;
  min-width: 0;
  min-height: calc(100dvh - 56px);
  padding-block: clamp(32px, 18dvh, 200px) 32px;
}
/* Let the file table scroll inside its region instead of widening the column. */
.first > * {
  min-width: 0;
}
.brand {
  display: flex;
  justify-content: center;
  margin-bottom: 8px;
}
.drop {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: clamp(28px, 6vw, 44px) 24px;
  border: 2px dashed var(--line);
  border-radius: calc(var(--r) + 4px);
  background: var(--panel);
  text-align: center;
}
.drop svg,
.lock svg {
  fill: none;
  stroke: var(--accent);
  stroke-width: 1.6;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.lock svg {
  stroke: currentColor;
  stroke-width: 2;
}
.drop p {
  margin: 0;
}
.drop-title {
  font: 600 18px var(--display);
}
.lock {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 13px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 8px 12px;
  margin-top: 4px;
}
.hint {
  color: var(--muted);
  font-size: 12px;
}
.pick {
  min-height: 42px;
  padding-inline: 22px;
}
.pick:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
input[type="file"] {
  position: absolute;
  width: 1px;
  opacity: 0;
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.toolbar h2 {
  display: flex;
  align-items: baseline;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
}
.count {
  color: var(--muted);
  font-weight: 500;
}
.grow {
  flex: 1;
}
.files th[scope="row"] {
  min-width: 12em;
  white-space: normal;
}
.name {
  font-weight: 500;
  overflow-wrap: anywhere;
}
.kept {
  display: block;
  margin-top: 2px;
}
.kept:empty {
  display: none;
}
.state {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
select.compact {
  min-height: 30px;
  max-width: 8em;
}
.verify {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  font: 700 12px / 1 var(--font);
}
.verify.good {
  color: var(--good);
}
.verify.warn {
  color: var(--warn);
}
.block {
  display: grid;
  gap: 16px;
}
.features {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr));
  gap: 12px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.features li {
  display: grid;
  align-content: start;
  gap: 6px;
  padding: 16px;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
}
.features h3 {
  font-size: 15px;
  font-weight: 600;
}
.features p {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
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
  min-height: 44px;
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
</style>
