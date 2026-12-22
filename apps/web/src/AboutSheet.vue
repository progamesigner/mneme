<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { REGIONS } from "./entry";
import { VERIFIED } from "./support";
import ContentCard from "./ui/ContentCard.vue";
import ScrollRegion from "./ui/ScrollRegion.vue";
import SideSheet from "./ui/SideSheet.vue";

// The explanations behind the footer links: how the numbers are worked out, which regions and versions are checked,
// and what data leaves the device. Each also opens from its old address (#method, #support, #privacy).
export type AboutTopic = "method" | "support" | "privacy";
defineProps<{ topic: AboutTopic | undefined }>();
const emit = defineEmits<{ close: [] }>();
const { t } = useI18n();
const regionText = (region: string) =>
  REGIONS.includes(region) ? t(`region.${region}`) : region;
const TITLES = {
  method: "home.method",
  support: "home.support",
  privacy: "home.privacy",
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
        <h2 id="about-title">{{ topic ? t(TITLES[topic]) : "" }}</h2>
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
    <template v-if="topic === 'privacy'">
      <p class="text">{{ t("home.privacyText") }}</p>
      <p class="text">{{ t("saved.note") }}</p>
    </template>
    <template v-else-if="topic === 'support'">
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
      <p class="text">{{ t("home.supportNote") }}</p>
    </template>
    <div v-else-if="topic === 'method'" class="methods">
      <details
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
        <summary>{{ t(`method.${k}.title`) }}</summary>
        <p>{{ t(`method.${k}.text`) }}</p>
      </details>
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
  min-height: var(--hit);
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
