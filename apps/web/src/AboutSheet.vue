<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { REGIONS } from "./entry";
import { SUPPORTED, VERIFIED } from "./support";
import ContentCard from "./ui/ContentCard.vue";
import { lastShown } from "./ui/last-shown";
import ScrollRegion from "./ui/ScrollRegion.vue";
import SideSheet from "./ui/SideSheet.vue";
import VerifyIcon from "./ui/VerifyIcon.vue";

// The explanations behind the footer links: how the numbers are worked out, which regions and versions are checked,
// and what data leaves the device. Each also opens from its old address (#method, #support, #privacy).
export type AboutTopic = "method" | "support" | "privacy" | "sources";
const props = defineProps<{ topic: AboutTopic | undefined }>();
const emit = defineEmits<{ close: [] }>();
const shown = lastShown(() => props.topic);
const { t } = useI18n();
const regionText = (region: string) =>
  REGIONS.includes(region) ? t(`region.${region}`) : region;
const TITLES = {
  method: "home.method",
  support: "home.support",
  privacy: "home.privacy",
  sources: "footer.sources",
} as const;
</script>

<template>
  <SideSheet
    :open="topic !== undefined"
    labelledby="about-title"
    @close="emit('close')"
  >
    <template #head>
      <div class="head">
        <h2 id="about-title">{{ shown ? t(TITLES[shown]) : "" }}</h2>
        <button
          type="button"
          class="close"
          :aria-label="t('settings.close')"
          @click="emit('close')"
        >
          ✕
        </button>
      </div>
    </template>
    <template v-if="shown === 'privacy'">
      <p class="text">{{ t("home.privacyText") }}</p>
      <p class="text">{{ t("saved.note") }}</p>
    </template>
    <template v-else-if="shown === 'sources'">
      <div class="sources">
        <a href="https://xivapi.com/" rel="noreferrer" class="source">
          <span class="source-head">
            <strong>XIVAPI</strong>
            <span class="ext" aria-hidden="true">↗</span>
          </span>
          <span class="source-desc">{{ t("sources.xivapi") }}</span>
        </a>
        <a
          href="https://github.com/OverlayPlugin/cactbot"
          rel="noreferrer"
          class="source"
        >
          <span class="source-head">
            <strong>cactbot</strong>
            <span class="tag">Apache-2.0</span>
            <span class="ext" aria-hidden="true">↗</span>
          </span>
          <span class="source-desc">{{ t("sources.cactbot") }}</span>
        </a>
        <a
          href="https://github.com/xivanalysis/xivanalysis"
          rel="noreferrer"
          class="source"
        >
          <span class="source-head">
            <strong>xivanalysis</strong>
            <span class="tag">MIT</span>
            <span class="ext" aria-hidden="true">↗</span>
          </span>
          <span class="source-desc">{{ t("sources.xivanalysis") }}</span>
        </a>
      </div>
      <p class="text copyright">{{ t("sources.copyright") }}</p>
    </template>
    <template v-else-if="shown === 'support'">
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
      </ContentCard>
      <p class="text">{{ t("home.supportNote") }}</p>
    </template>
    <div v-else-if="shown === 'method'" class="methods">
      <section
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
        <h3>{{ t(`method.${k}.title`) }}</h3>
        <p>{{ t(`method.${k}.text`) }}</p>
      </section>
    </div>
  </SideSheet>
</template>

<style scoped>
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
h2 {
  font-size: 18px;
}
.close {
  display: grid;
  place-items: center;
  width: var(--hit);
  height: var(--hit);
  padding: 0;
  border: var(--bw) solid var(--line);
  border-radius: 10px;
}
.text {
  margin: 0;
  color: var(--muted);
  line-height: 1.7;
}
.sources,
.methods {
  display: grid;
  background: var(--panel);
  border: var(--bw) solid var(--line);
  border-radius: var(--r);
  overflow: hidden;
}
.source {
  display: grid;
  gap: 4px;
  padding: 14px 16px;
  color: inherit;
  text-decoration: none;
}
.source + .source {
  border-top: 1px solid var(--hair);
}
.source-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.source-head strong {
  font-size: 15px;
  font-weight: 600;
}
.ext {
  margin-inline-start: auto;
  color: var(--muted);
  font-size: 15px;
}
.source:hover {
  background: var(--raise);
}
.source:hover strong,
.source:hover .ext {
  color: var(--accent);
}
.source-desc {
  color: var(--muted);
  font-size: 13px;
  line-height: 1.6;
}
.copyright {
  font-size: 12px;
}
.method {
  display: grid;
  gap: 6px;
  padding: 16px;
}
.method + .method {
  border-top: 1px solid var(--hair);
}
.method h3 {
  font-size: 15px;
  font-weight: 600;
}
.method p {
  margin: 0;
  color: var(--muted);
  font-size: 13px;
  line-height: 1.7;
}
</style>
