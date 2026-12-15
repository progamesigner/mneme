<script setup lang="ts">
import type { LogHeader } from "@review/source-act";
import { useI18n } from "vue-i18n";
import type { Entry } from "./entry";
import { REGIONS } from "./entry";
import { useFormat } from "./format";
import InfoTip from "./InfoTip.vue";
import ProgressRing from "./ProgressRing.vue";
import { supportOf } from "./support";

defineProps<{
  entries: readonly Entry[];
  busy: boolean;
  duplicates: number;
  windows: number;
}>();
const emit = defineEmits<{
  open: [files: FileList | null];
  patch: [index: number, change: Partial<Entry>];
  cancel: [];
  clear: [];
  report: [];
}>();
const { t } = useI18n();
const { list, mb, size } = useFormat();

const regionText = (region: string | undefined) =>
  region === undefined
    ? t("notRecorded")
    : REGIONS.includes(region)
      ? t(`region.${region}`)
      : region;
const supportText = (e: Entry) => {
  const s = supportOf(e.header, e.region, e.version);
  return s.verified
    ? t("support.verified", {
        region: regionText(s.region),
        version: s.version,
      })
    : t("support.unverified", {
        list: list(s.missing.map((m) => t(`support.${m}`))),
      });
};
const statusText = (e: Entry) => {
  if (e.state === "waiting") return t("file.waiting");
  const windows = e.report?.windows.length ?? 0;
  if (e.state === "reading")
    return (
      t("file.reading", { read: mb(e.read), size: mb(e.file.size) }) +
      (e.report ? t("file.readingWindows", { n: windows }, windows) : "")
    );
  if (e.state === "error") return t("file.error", { reason: e.failure });
  if (e.report === undefined) return t("file.notAct");
  if (e.partial)
    return t(
      "file.stopped",
      { read: mb(e.read), size: mb(e.file.size), n: windows },
      windows,
    );
  return t("file.windows", { n: windows }, windows);
};
const tone = (e: Entry) =>
  e.state === "error" || (e.state === "done" && !e.report)
    ? "bad"
    : e.state === "done" && !e.partial
      ? "good"
      : "accent";
const formatText = (header: LogHeader | undefined) =>
  header?.plugin === undefined
    ? t("file.noPlugin")
    : t("file.plugin", { version: header.plugin });
const pick = (event: Event) => {
  const input = event.target as HTMLInputElement;
  emit("open", input.files);
  input.value = "";
};
</script>

<template>
  <section class="import" aria-labelledby="files-title">
    <h1 id="files-title" class="visually-hidden">{{ t("files.heading") }}</h1>
    <div class="drop">
      <p class="drop-title">{{ t("files.drop") }}</p>
      <label class="button primary">
        {{ entries.length ? t("files.add") : t("files.choose") }}
        <input type="file" accept=".log,.txt" multiple @change="pick">
      </label>
      <p class="lock">{{ t("files.lock") }}</p>
    </div>
    <p v-if="duplicates > 0" role="status">
      {{ t("files.duplicates", { n: duplicates }, duplicates) }}
    </p>
    <template v-if="entries.length > 0">
      <!-- biome-ignore lint/a11y/noNoninteractiveTabindex: lets keyboard users scroll a wide table (Safari does not focus scrollers) -->
      <section class="scroll" tabindex="0" aria-labelledby="files-title">
        <table class="files">
          <thead>
            <tr>
              <th scope="col">{{ t("files.file") }}</th>
              <th scope="col">{{ t("files.state") }}</th>
              <th scope="col">{{ t("files.format") }}</th>
              <th scope="col">{{ t("files.region") }}</th>
              <th scope="col">{{ t("files.version") }}</th>
              <th scope="col">
                <span class="head">
                  {{ t("files.support") }}
                  <InfoTip :label="t('files.supportTip')">
                    {{ t("files.note") }}
                  </InfoTip>
                </span>
              </th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="(e, i) in entries" :key="i">
              <th scope="row">
                {{ e.file.name }}<br><small>{{ size(e.file.size) }}</small>
              </th>
              <td
                :data-label="t('files.state')"
                :role="e.state === 'error' ? 'alert' : undefined"
              >
                <span class="state">
                  <ProgressRing
                    :value="e.state === 'waiting' ? 0 : e.read"
                    :max="e.file.size || 1"
                    :label="t('files.progressOf', { file: e.file.name })"
                    :tone="tone(e)"
                    :size="22"
                  />
                  {{ statusText(e) }}
                </span>
              </td>
              <td :data-label="t('files.format')">
                {{ e.report ? formatText(e.header) : "—" }}
              </td>
              <td :data-label="t('files.region')">
                <select
                  v-if="e.report"
                  :value="e.region"
                  :aria-label="t('files.regionOf', { file: e.file.name })"
                  @change="
                    emit('patch', i, {
                      region: ($event.target as HTMLSelectElement).value,
                    })
                  "
                >
                  <option value="">
                    {{
                      t("files.fromLog", {
                        region: regionText(e.header?.region),
                      })
                    }}
                  </option>
                  <option v-for="key in REGIONS" :key="key" :value="key">
                    {{ regionText(key) }}
                  </option>
                </select>
              </td>
              <td :data-label="t('files.version')">
                <input
                  v-if="e.report"
                  :value="e.version"
                  :aria-label="t('files.versionOf', { file: e.file.name })"
                  :placeholder="t('files.versionExample')"
                  size="6"
                  @change="
                    emit('patch', i, {
                      version: ($event.target as HTMLInputElement).value,
                    })
                  "
                >
              </td>
              <td :data-label="t('files.support')">
                {{ e.report ? supportText(e) : "—" }}
              </td>
            </tr>
          </tbody>
        </table>
      </section>
      <div class="actions">
        <button v-if="busy" type="button" @click="emit('cancel')">
          {{ t("files.stop") }}
        </button>
        <button v-else type="button" @click="emit('clear')">
          {{ t("files.clear") }}
        </button>
        <button
          v-if="windows > 0"
          type="button"
          class="primary"
          @click="emit('report')"
        >
          {{ t("files.open") }}
        </button>
      </div>
      <p v-if="!busy && windows === 0">{{ t("files.noWindows") }}</p>
    </template>
  </section>
</template>

<style scoped>
.import {
  display: grid;
  gap: 16px;
}
.drop {
  display: grid;
  justify-items: center;
  gap: 12px;
  padding: clamp(24px, 6vw, 56px) 16px;
  border: 2px dashed var(--line);
  border-radius: var(--r);
  background: var(--panel);
  text-align: center;
}
.drop-title {
  margin: 0;
  font: 600 18px var(--display);
  color: var(--text);
}
.lock {
  margin: 0;
  font-size: 13px;
  color: var(--muted);
}
input[type="file"] {
  position: absolute;
  opacity: 0;
  width: 1px;
}
.button:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
.scroll {
  overflow-x: auto;
  container-type: inline-size;
  background: var(--panel);
  border: var(--bw) solid var(--hair);
  border-radius: var(--r);
}
.files {
  width: 100%;
  border-collapse: collapse;
  font-size: 14px;
}
.files th,
.files td {
  padding: 10px 12px;
  border-top: 1px solid var(--hair);
  text-align: start;
  vertical-align: top;
}
.files thead th {
  border-top: 0;
  background: var(--raise);
  color: var(--muted);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.files th[scope="row"] {
  min-width: 11em;
  font-weight: 500;
  overflow-wrap: anywhere;
}
.files small {
  color: var(--muted);
}
.head,
.state {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
p {
  margin: 0;
  color: var(--muted);
  font-size: 14px;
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
    padding: 8px 12px;
    border-top: 1px solid var(--hair);
  }
  .files th,
  .files td {
    padding: 2px 0;
    border: 0;
  }
  .files td::before {
    content: attr(data-label) "：";
    color: var(--muted);
  }
}
</style>
