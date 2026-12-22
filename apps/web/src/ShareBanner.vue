<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import { useFormat } from "./format";
import type { OpenedShare } from "./share-flow";
import InfoTip from "./ui/InfoTip.vue";

// The line under the top bar on every page of a share: whose it is (someone else's, read-only), what it holds and
// until when, how sharing works, and the way to this page for your own logs.
const props = defineProps<{ share: OpenedShare; fights: number }>();
const { t } = useI18n();
const { date } = useFormat();
const facts = computed(() => {
  const s = props.share;
  return [
    s.payload.scope.kind === "file"
      ? t("viewer.bannerFile", { n: props.fights }, props.fights)
      : "",
    s.payload.names ? t("viewer.bannerNames") : t("viewer.bannerNumbers"),
    s.expiresAt === undefined
      ? ""
      : t("viewer.bannerExpires", { date: date(s.expiresAt) }),
  ]
    .filter(Boolean)
    .join(t("members.dpsSep"));
});
</script>

<template>
  <aside class="banner" :aria-label="t('viewer.bannerTitle')">
    <svg class="eye" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
    <strong>{{ t("viewer.bannerTitle") }}</strong>
    <span class="facts"
      >{{ facts }}
      <InfoTip :label="t('viewer.bannerTip')">
        <span class="about">
          <span>{{ t("viewer.readOnly") }}</span>
          <span
            >{{ t("viewer.analysis") }} v{{ share.payload.analysisVersion
            }}<template v-if="share.payload.analysisVersion < ANALYSIS_VERSION"
              >（{{
                t("stale.shared", {
                  v: share.payload.analysisVersion,
                  now: ANALYSIS_VERSION,
                })
              }}）</template
            ></span
          >
          <span v-if="share.createdAt !== undefined"
            >{{ t("viewer.shared") }} {{ date(share.createdAt) }}</span
          >
          <span v-if="!share.payload.names">{{ t("viewer.datesOnly") }}</span>
          <span>{{ t("viewer.encrypted") }}</span>
        </span>
      </InfoTip></span
    >
    <span class="grow"></span>
    <a class="btn primary" href="/">{{ t("viewer.tryOwn") }}</a>
  </aside>
</template>

<style scoped>
/* As the board: an eye and who shared it on the left, a filled button to try your own log on the right. */
.banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px clamp(12px, 3vw, 24px);
  border-bottom: var(--bw) solid var(--line);
  background: var(--soft);
  font-size: 13px;
}
.facts {
  color: var(--muted);
}
.about {
  display: grid;
  gap: 6px;
}
.grow {
  flex: 1;
}
.eye {
  flex: none;
  width: 20px;
  height: 20px;
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
}
strong {
  color: var(--accent);
}
a.btn {
  text-decoration: none;
}
</style>
