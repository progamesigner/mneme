<script setup lang="ts">
import { computed, nextTick, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { type AboutTopic, aboutPanel } from "./about";
import { REGIONS } from "./entry";
import { SUPPORTED, VERIFIED } from "./support";
import { lastShown } from "./ui/last-shown";
import ScrollRegion from "./ui/ScrollRegion.vue";
import SideSheet from "./ui/SideSheet.vue";
import VerifyIcon from "./ui/VerifyIcon.vue";

type LicenseNotice = {
  name: string;
  version: string;
  identifier: string;
  text: string;
  repository: string;
};

const props = defineProps<{ topic: AboutTopic | undefined }>();
const emit = defineEmits<{ close: [] }>();
const shown = lastShown(() => props.topic);
const { t } = useI18n();
const panel = computed(() => shown.value && aboutPanel(shown.value));
const notices = shallowRef<LicenseNotice[]>();
const loading = ref(false);
const failed = ref(false);
async function loadNotices() {
  if (loading.value || notices.value) return;
  loading.value = true;
  failed.value = false;
  try {
    const response = await fetch("/licenses/notices.json", {
      cache: "no-cache",
    });
    if (!response.ok) throw new Error("Licence notices unavailable");
    notices.value = await response.json();
  } catch {
    failed.value = true;
  } finally {
    loading.value = false;
  }
}
async function opened() {
  const topic = props.topic;
  if (!topic) return;
  if (aboutPanel(topic) === "licenses") void loadNotices();
  await nextTick();
  if (props.topic !== topic || topic === "privacy") return;
  if (topic === "support" || topic === "sources") {
    document
      .getElementById(`about-${topic}`)
      ?.scrollIntoView({ block: "start" });
  } else {
    document
      .getElementById("about-title")
      ?.closest("dialog")
      ?.scrollTo({ top: 0 });
  }
}
watch(() => props.topic, opened, { flush: "post" });
onMounted(opened);
const regionText = (region: string) =>
  REGIONS.includes(region) ? t(`region.${region}`) : region;
const TITLES = {
  method: "home.method",
  privacy: "home.privacy",
  licenses: "footer.licenses",
} as const;
// What "How it is worked out" explains, in reading order.
const METHODS = [
  "fights",
  "dps",
  "metrics",
  "healing",
  "deaths",
  "statuses",
  "data",
] as const;
</script>

<template>
  <SideSheet
    :open="topic !== undefined"
    labelledby="about-title"
    :title="panel ? t(TITLES[panel]) : ''"
    :close-label="t('settings.close')"
    @close="emit('close')"
  >
    <template v-if="panel === 'privacy'">
      <p class="text">{{ t("home.privacyText") }}</p>
      <p class="text">{{ t("saved.note") }}</p>
    </template>
    <template v-else-if="panel === 'method'">
      <section class="down gap-16" aria-labelledby="about-method">
        <h3 id="about-method" class="section">{{ t("home.method") }}</h3>
        <div class="card flush ruled">
          <section v-for="k in METHODS" :key="k" class="method down">
            <h4>{{ t(`method.${k}.title`) }}</h4>
            <p>{{ t(`method.${k}.text`) }}</p>
          </section>
        </div>
      </section>
      <section class="down gap-16" aria-labelledby="about-support">
        <h3 id="about-support" class="section">{{ t("home.support") }}</h3>
        <div class="card flush">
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
                  <td>
                    <span class="tag good"
                      ><VerifyIcon level="verified" />{{
                        t("home.verified")
                      }}</span
                    >
                  </td>
                </tr>
                <tr v-for="s in SUPPORTED" :key="s.region">
                  <td>{{ regionText(s.region) }}</td>
                  <td>{{ s.versions.join(t("dotSep")) }}</td>
                  <td>—</td>
                  <td>—</td>
                  <td>
                    <span class="tag"
                      ><VerifyIcon level="supported" />{{
                        t("home.supported")
                      }}</span
                    >
                  </td>
                </tr>
                <tr>
                  <td>{{ t("home.otherRegions") }}</td>
                  <td>{{ t("home.otherVersions") }}</td>
                  <td>—</td>
                  <td>—</td>
                  <td>
                    <span class="tag warn"
                      ><VerifyIcon level="unverified" />{{
                        t("home.unverified")
                      }}</span
                    >
                  </td>
                </tr>
              </tbody>
            </table>
          </ScrollRegion>
        </div>
        <p class="text">{{ t("home.supportNote") }}</p>
      </section>
    </template>
    <template v-else-if="panel === 'licenses'">
      <section class="down gap-16" aria-labelledby="about-sources">
        <h3 id="about-sources" class="section">{{ t("footer.sources") }}</h3>
        <div class="card flush ruled">
          <a
            href="https://xivapi.com/"
            rel="noreferrer"
            class="source down gap-4"
          >
            <span class="source-head across">
              <strong>XIVAPI</strong>
              <span class="ext section push" aria-hidden="true">↗</span>
            </span>
            <span class="source-desc muted">{{ t("sources.xivapi") }}</span>
          </a>
          <a
            href="https://github.com/OverlayPlugin/cactbot"
            rel="noreferrer"
            class="source down gap-4"
          >
            <span class="source-head across">
              <strong>cactbot</strong>
              <span class="tag">Apache-2.0</span>
              <span class="ext section push" aria-hidden="true">↗</span>
            </span>
            <span class="source-desc muted">{{ t("sources.cactbot") }}</span>
          </a>
          <a
            href="https://github.com/xivanalysis/xivanalysis"
            rel="noreferrer"
            class="source down gap-4"
          >
            <span class="source-head across">
              <strong>xivanalysis</strong>
              <span class="tag">MIT</span>
              <span class="ext section push" aria-hidden="true">↗</span>
            </span>
            <span class="source-desc muted">{{
              t("sources.xivanalysis")
            }}</span>
          </a>
        </div>
        <p class="text copyright">{{ t("sources.copyright") }}</p>
      </section>
      <section class="down gap-16 notices" aria-labelledby="about-licenses">
        <h3 id="about-licenses" class="section">{{ t("licenses.title") }}</h3>
        <p v-if="loading" class="note" role="status">
          {{ t("licenses.loading") }}
        </p>
        <p v-else-if="failed" class="note" role="status">
          {{ t("licenses.failed") }}
        </p>
        <div v-else-if="notices" class="card flush ruled">
          <div
            v-for="notice in notices"
            :key="`${notice.name}@${notice.version}`"
            class="notice source"
          >
            <details>
              <summary>
                <svg class="glyph" viewBox="0 0 20 20" aria-hidden="true">
                  <path d="m6 3 8 7-8 7" />
                </svg>
                <span class="source-head notice-head">
                  <strong
                    ><template
                      v-for="(part, index) in notice.name.split(/(?<=[/-])/u)"
                      :key="index"
                      >{{ part }}<wbr></template
                    ></strong
                  >
                  <span class="notice-meta">
                    <span v-if="notice.version" class="muted">{{
                      notice.version
                    }}</span>
                    <span class="tag">{{ notice.identifier }}</span>
                  </span>
                </span>
              </summary>
              <pre>{{ notice.text }}</pre>
            </details>
            <a :href="notice.repository" rel="noreferrer" class="repository ext"
              >GitHub <span aria-hidden="true">↗</span></a
            >
          </div>
        </div>
      </section>
    </template>
  </SideSheet>
</template>

<style scoped>
.text {
  color: var(--muted);
  line-height: 1.7;
}
.source {
  padding: 12px 16px;
  color: inherit;
  text-decoration: none;
}
.source-head strong {
  font-size: var(--fs-section);
  font-weight: 600;
}
.notice-head strong {
  min-inline-size: 0;
  overflow-wrap: normal;
}
.ext {
  color: var(--muted);
}
.source:hover {
  background: var(--raise);
}
.source:hover strong,
.source:hover .ext {
  color: var(--accent);
}
.source-desc {
  font-size: var(--fs-body);
  line-height: 1.6;
}
.copyright {
  font-size: var(--fs-label);
}
.method {
  padding: 16px;
}
.method h4 {
  font-size: var(--fs-section);
  font-weight: 600;
}
.method p {
  color: var(--muted);
  font-size: var(--fs-body);
  line-height: 1.7;
}
.notices {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}
.notice {
  position: relative;
}
.notice-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.notice-meta {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.repository {
  position: absolute;
  inset-block-start: 12px;
  inset-inline-end: 16px;
  font-size: var(--fs-section);
  white-space: nowrap;
  text-decoration: none;
}
.notice summary {
  display: grid;
  grid-template-columns: 18px minmax(0, 1fr);
  gap: 8px;
  padding-inline-end: calc(5em + 8px);
  list-style: none;
  cursor: pointer;
  font-size: var(--fs-section);
}
.notice summary::-webkit-details-marker {
  display: none;
}
.notice summary .glyph {
  margin-top: 3px;
  @media (prefers-reduced-motion: no-preference) {
    transition: rotate var(--motion-quick) var(--ease-out);
  }
}
.notice details[open] .glyph {
  rotate: 90deg;
}
.notice pre {
  margin: 16px 0 0 calc(18px + 8px);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: var(--fs-label);
  line-height: 1.6;
}
</style>
