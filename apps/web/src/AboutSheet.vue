<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { REGIONS } from "./entry";
import { SUPPORTED, VERIFIED } from "./support";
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
    :title="shown ? t(TITLES[shown]) : ''"
    :close-label="t('settings.close')"
    @close="emit('close')"
  >
    <template v-if="shown === 'privacy'">
      <p class="text">{{ t("home.privacyText") }}</p>
      <p class="text">{{ t("saved.note") }}</p>
    </template>
    <template v-else-if="shown === 'sources'">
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
          <span class="source-desc muted">{{ t("sources.xivanalysis") }}</span>
        </a>
      </div>
      <p class="text copyright">{{ t("sources.copyright") }}</p>
    </template>
    <template v-else-if="shown === 'support'">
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
    </template>
    <div v-else-if="shown === 'method'" class="card flush ruled">
      <section v-for="k in METHODS" :key="k" class="method down">
        <h3>{{ t(`method.${k}.title`) }}</h3>
        <p>{{ t(`method.${k}.text`) }}</p>
      </section>
    </div>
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
.method h3 {
  font-size: var(--fs-section);
  font-weight: 600;
}
.method p {
  color: var(--muted);
  font-size: var(--fs-body);
  line-height: 1.7;
}
</style>
