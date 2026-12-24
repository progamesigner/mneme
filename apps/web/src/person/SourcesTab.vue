<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { damageSources } from "../team";
import DataTable from "../ui/DataTable.vue";
import GameIcon from "../ui/GameIcon.vue";
import ShareMeter from "../ui/ShareMeter.vue";

// Where the member's damage came from: a stacked bar of the top skills, every damaging skill with its average
// per cast, then every skill and status on request.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { number, percent, skillName, list, kindText, recastText } = useFormat();
const { window } = usePull();
const TOP = 6;
const row = computed(() => props.analysis.row);
const sources = computed(() => damageSources(row.value.skills, TOP));
const share = (damage: number) =>
  row.value.damage ? damage / row.value.damage : 0;
const name = (k: { actionId: number; name: string; pet: boolean }) =>
  skillName(k.actionId, k.name) + (k.pet ? t("pet") : "");
const effectName = (e: { effectId: number; name: string }) =>
  window.value.partyBuffs.find((c) => c.effectId === e.effectId)?.name ||
  e.name ||
  t("noName");
const columns = computed(() => ({
  skill: { key: "skill", label: t("person.skill") },
  casts: { key: "casts", label: t("person.casts"), num: true },
  share: { key: "share", label: t("person.share") },
}));
const skills = computed(() =>
  row.value.skills.map((k) => ({
    ...k,
    key: `${k.pet}:${k.actionId}`,
    cells: {
      casts: k.casts,
      average: k.casts ? number(k.damage / k.casts) : "—",
      recast: { text: recastText(k), tone: "muted" },
      damage: k.damage ? number(k.damage) : "—",
      heal: k.heal ? number(k.heal) : "—",
    },
  })),
);
const effects = computed(() =>
  [...row.value.effects].sort((a, b) => b.share - a.share),
);
</script>

<template>
  <div class="sources">
    <p v-if="sources.top.length === 0" class="note">
      {{ t("person.noSkills") }}
    </p>
    <template v-else>
      <div
        class="stack"
        role="img"
        :aria-label="
          list(sources.top.map((k) => `${name(k)} ${percent(share(k.damage))}`))
        "
      >
        <span
          v-for="(k, i) in sources.top"
          :key="`${k.pet}:${k.actionId}`"
          :style="{ flexGrow: share(k.damage), opacity: 1 - i * 0.13 }"
        ></span>
        <span
          class="rest"
          :style="{ flexGrow: share(sources.rest.damage) }"
        ></span>
      </div>
      <DataTable
        :label="t('person.sources')"
        :columns="[
          columns.skill,
          columns.casts,
          { key: 'average', label: t('person.average'), num: true },
          columns.share,
        ]"
        :rows="
          skills.filter((k) => k.damage > 0).sort((a, b) => b.damage - a.damage)
        "
      >
        <template #skill="{ row: k }">
          <span class="skill">
            <GameIcon
              :src="k.pet ? undefined : actionIcon(k.actionId)"
              :name="name(k)"
              :size="22"
            />
            {{ name(k) }}
          </span>
        </template>
        <template #share="{ row: k }">
          <ShareMeter :value="share(k.damage)" tone="accent" width="80px">{{
            percent(share(k.damage))
          }}</ShareMeter>
        </template>
      </DataTable>
    </template>
    <details v-if="row.skills.length" class="more">
      <summary>
        {{ t("person.allSkills", { n: row.skills.length }, row.skills.length) }}
      </summary>
      <DataTable
        :label="t('person.skillsTitle')"
        :columns="[
          columns.skill,
          { key: 'type', label: t('person.type') },
          { key: 'recast', label: t('person.baseRecast') },
          columns.casts,
          { key: 'damage', label: t('person.damage'), num: true },
          columns.share,
          { key: 'heal', label: t('person.heal'), num: true },
        ]"
        :rows="skills"
      >
        <template #skill="{ row: k }">
          <span class="skill">
            <GameIcon
              :src="k.pet ? undefined : actionIcon(k.actionId)"
              :name="name(k)"
              :size="22"
            />
            {{ name(k) }}
          </span>
        </template>
        <template #type="{ row: k }">
          <span class="tag" :class="{ accent: k.kind === 'gcd' }">{{
            kindText(k.kind)
          }}</span>
        </template>
        <template #share="{ row: k }">
          <ShareMeter
            v-if="k.damage"
            :value="share(k.damage)"
            tone="accent"
            width="56px"
            >{{
              percent(share(k.damage))
            }}</ShareMeter
          >
          <span v-else class="muted">—</span>
        </template>
      </DataTable>
    </details>
    <details class="more">
      <summary>{{ t("person.statusTitle") }}</summary>
      <p v-if="effects.length === 0" class="note">{{ t("person.noStatus") }}</p>
      <ul v-else class="statuses">
        <li v-for="e in effects" :key="e.effectId">
          <span class="status-name">
            {{ effectName(e) }}
            <span v-if="e.party" class="tag accent">{{
              t("person.partyBuff")
            }}</span>
          </span>
          <ShareMeter
            :value="e.share"
            :tone="e.party ? 'accent' : 'muted'"
            width="80px"
            >{{
              percent(e.share)
            }}</ShareMeter
          >
        </li>
      </ul>
    </details>
  </div>
</template>

<style scoped>
.sources {
  display: grid;
  gap: 12px;
}
.stack {
  display: flex;
  gap: 2px;
  height: 12px;
  overflow: hidden;
  border-radius: 6px;
}
.stack span {
  flex: 0 0 0;
  background: var(--accent);
}
.stack .rest {
  background: var(--line);
}
.skill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}
.more {
  border-top: 1px solid var(--hair);
  padding-top: 8px;
}
.more summary {
  min-height: 32px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--accent);
  font-weight: 600;
  cursor: pointer;
  list-style: none;
}
.more summary::-webkit-details-marker {
  display: none;
}
.more summary::before {
  content: "›";
  @media (prefers-reduced-motion: no-preference) {
    transition: rotate var(--motion-quick) var(--ease-out);
  }
}
.more[open] summary::before {
  rotate: 90deg;
}
.more[open] summary {
  margin-bottom: 8px;
}
.statuses {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
  gap: 6px 24px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.statuses li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 28px;
  border-bottom: 1px solid var(--hair);
  font-size: 13px;
}
.status-name {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
</style>
