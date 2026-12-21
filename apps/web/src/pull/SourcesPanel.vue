<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import { damageSources } from "../team";
import ContentCard from "../ui/ContentCard.vue";
import GameIcon from "../ui/GameIcon.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import ShareMeter from "../ui/ShareMeter.vue";
import { usePull } from "./context";

// Where the member's damage came from: a stacked bar, the top skills, then every skill and status on request.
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
const effects = computed(() =>
  [...row.value.effects].sort((a, b) => b.share - a.share),
);
</script>

<template>
  <ContentCard
    :title="t('person.sources')"
    heading-id="sources-title"
    class="sources"
  >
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
      <ul class="top">
        <li v-for="k in sources.top" :key="`${k.pet}:${k.actionId}`">
          <GameIcon
            :src="k.pet ? undefined : actionIcon(k.actionId)"
            :name="name(k)"
            :size="24"
          />
          <span class="name">{{ name(k) }}</span>
          <span class="value"
            ><b>{{ percent(share(k.damage)) }}</b>・{{
              t("person.castCount", { n: k.casts }, k.casts)
            }}</span
          >
          <span class="bar" aria-hidden="true"
            ><span
              :style="{
                width: `${(k.damage / (sources.top[0]?.damage || 1)) * 100}%`,
              }"
            ></span></span
          >
        </li>
        <li v-if="sources.rest.count" class="rest-row">
          <GameIcon :src="undefined" :size="24" />
          <span class="name">{{
            t(
              "person.otherSkills",
              { n: sources.rest.count },
              sources.rest.count,
            )
          }}</span>
          <span class="value"
            ><b>{{ percent(share(sources.rest.damage)) }}</b>・{{
              t(
                "person.castCount",
                { n: sources.rest.casts },
                sources.rest.casts,
              )
            }}</span
          >
          <span class="bar" aria-hidden="true"
            ><span
              :style="{
                width: `${(sources.rest.damage / (sources.top[0]?.damage || 1)) * 100}%`,
              }"
            ></span></span
          >
        </li>
      </ul>
    </template>
    <details v-if="row.skills.length" class="more">
      <summary>
        {{ t("person.allSkills", { n: row.skills.length }, row.skills.length) }}
      </summary>
      <ScrollRegion cards :label="t('person.skillsTitle')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("person.skill") }}</th>
              <th scope="col">{{ t("person.type") }}</th>
              <th scope="col">{{ t("person.baseRecast") }}</th>
              <th scope="col" class="num">{{ t("person.casts") }}</th>
              <th scope="col" class="num">{{ t("person.damage") }}</th>
              <th scope="col">{{ t("person.share") }}</th>
              <th scope="col" class="num">{{ t("person.heal") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="k in row.skills" :key="`${k.pet}:${k.actionId}`">
              <th scope="row">
                <span class="skill">
                  <GameIcon
                    :src="k.pet ? undefined : actionIcon(k.actionId)"
                    :name="name(k)"
                    :size="22"
                  />
                  {{ name(k) }}
                </span>
              </th>
              <td :data-label="t('person.type')">
                <span class="tag" :class="{ accent: k.kind === 'gcd' }">{{
                  kindText(k.kind)
                }}</span>
              </td>
              <td :data-label="t('person.baseRecast')" class="muted">
                {{ recastText(k) }}
              </td>
              <td :data-label="t('person.casts')" class="num">{{ k.casts }}</td>
              <td :data-label="t('person.damage')" class="num">
                {{ k.damage ? number(k.damage) : "—" }}
              </td>
              <td :data-label="t('person.share')">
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
              </td>
              <td :data-label="t('person.heal')" class="num">
                {{ k.heal ? number(k.heal) : "—" }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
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
  </ContentCard>
</template>

<style scoped>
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
.top {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 10px 24px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.top li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px 10px;
}
.name {
  overflow: hidden;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.value {
  color: var(--muted);
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  text-align: end;
  white-space: nowrap;
}
.value b {
  color: var(--text);
}
.bar {
  grid-column: 2 / -1;
  height: 4px;
  overflow: hidden;
  border-radius: 2px;
  background: var(--hair);
}
.bar span {
  display: block;
  height: 100%;
  background: var(--accent);
}
.rest-row .bar span {
  background: var(--muted);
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
