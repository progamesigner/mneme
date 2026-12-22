<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { damageSources } from "../team";
import GameIcon from "../ui/GameIcon.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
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
const dealt = computed(() =>
  row.value.skills
    .filter((k) => k.damage > 0)
    .sort((a, b) => b.damage - a.damage),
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
      <ScrollRegion cards :label="t('person.sources')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("person.skill") }}</th>
              <th scope="col" class="num">{{ t("person.casts") }}</th>
              <th scope="col" class="num">{{ t("person.average") }}</th>
              <th scope="col">{{ t("person.share") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="k in dealt" :key="`${k.pet}:${k.actionId}`">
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
              <td :data-label="t('person.casts')" class="num">{{ k.casts }}</td>
              <td :data-label="t('person.average')" class="num">
                {{ k.casts ? number(k.damage / k.casts) : "—" }}
              </td>
              <td :data-label="t('person.share')">
                <ShareMeter
                  :value="share(k.damage)"
                  tone="accent"
                  width="80px"
                  >{{
                    percent(share(k.damage))
                  }}</ShareMeter
                >
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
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
