<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { ANALYSIS_VERSION } from "./analysis-version";
import { useFormat } from "./format";
import type { OpenedShare, SharingProblem } from "./share-flow";
import ContentCard from "./ui/ContentCard.vue";
import LinkActions from "./ui/LinkActions.vue";

// The first page of a share link: what the share holds and until when, or why it cannot be opened. The report
// itself opens in the same pull and overview pages the sharer saw, read-only. The link can be passed on from here.
export type ViewerState =
  | { status: "loading" }
  | { status: "error"; problem: SharingProblem }
  | { status: "ready"; share: OpenedShare };

defineProps<{ state: ViewerState; link: string }>();
const emit = defineEmits<{ view: []; retry: [] }>();
const { t } = useI18n();
const { date } = useFormat();
const reload = () => location.reload();
</script>

<template>
  <section class="viewer" aria-labelledby="viewer-title">
    <h1 id="viewer-title">{{ t("viewer.title") }}</h1>
    <p v-if="state.status === 'loading'" role="status">
      {{ t("viewer.loading") }}
    </p>
    <template v-else-if="state.status === 'error'">
      <p class="problem" role="alert">
        {{ t(`shareError.${state.problem}`) }}
      </p>
      <p>
        <button
          v-if="state.problem === 'newer'"
          type="button"
          class="btn primary"
          @click="reload"
        >
          {{ t("viewer.reload") }}
        </button>
        <button
          v-else-if="state.problem === 'offline' || state.problem === 'failed'"
          type="button"
          class="btn primary"
          @click="emit('retry')"
        >
          {{ t("share.retry") }}
        </button>
      </p>
    </template>
    <template v-else>
      <p>{{ t("viewer.readOnly") }}</p>
      <ContentCard tag="div">
        <dl class="facts">
          <div>
            <dt>{{ t("viewer.scope") }}</dt>
            <dd>
              {{
                state.share.payload.scope.kind === "window"
                  ? t("viewer.pull")
                  : t("viewer.file")
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t("viewer.players") }}</dt>
            <dd>
              {{
                state.share.payload.names
                  ? t("viewer.namesOn")
                  : t("viewer.namesOff")
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t("viewer.analysis") }}</dt>
            <dd>
              v{{ state.share.payload.analysisVersion }}
              <span
                v-if="state.share.payload.analysisVersion < ANALYSIS_VERSION"
                class="tag warn"
                >{{
                  t("stale.mark", { v: state.share.payload.analysisVersion })
                }}</span
              >
            </dd>
          </div>
          <div>
            <dt>{{ t("viewer.shared") }}</dt>
            <dd>
              {{
                state.share.createdAt === undefined
                  ? "—"
                  : date(state.share.createdAt)
              }}
            </dd>
          </div>
          <div>
            <dt>{{ t("viewer.expires") }}</dt>
            <dd>
              {{
                state.share.expiresAt === undefined
                  ? "—"
                  : date(state.share.expiresAt)
              }}
            </dd>
          </div>
        </dl>
      </ContentCard>
      <p
        v-if="state.share.payload.analysisVersion < ANALYSIS_VERSION"
        class="note"
      >
        {{
          t("stale.shared", {
            v: state.share.payload.analysisVersion,
            now: ANALYSIS_VERSION,
          })
        }}
      </p>
      <p v-if="!state.share.payload.names" class="note">
        {{ t("viewer.datesOnly") }}
      </p>
      <p class="note">{{ t("viewer.encrypted") }}</p>
      <p class="actions">
        <button type="button" class="btn primary" @click="emit('view')">
          {{ t("viewer.view") }}
        </button>
        <LinkActions :link="link" regular />
      </p>
    </template>
    <p class="note">
      <a href="/">{{ t("viewer.home") }}</a>
    </p>
  </section>
</template>

<style scoped>
.viewer {
  display: grid;
  gap: 16px;
  max-width: 640px;
  margin: clamp(16px, 8dvh, 80px) auto 0;
}
h1 {
  font: 600 22px var(--display);
}
p {
  margin: 0;
}
.problem {
  padding: 10px 12px;
  border-inline-start: 3px solid var(--bad);
  background: var(--soft);
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 160px), 1fr));
  gap: 12px 20px;
  margin: 0;
}
.facts dt {
  color: var(--muted);
  font-size: 12px;
}
.facts dd {
  margin: 2px 0 0;
  font-weight: 600;
}
a {
  color: inherit;
  text-underline-offset: 3px;
}
a:hover {
  color: var(--accent);
}
.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
}
.facts .tag {
  margin-inline-start: 6px;
  font-weight: 500;
}
</style>
