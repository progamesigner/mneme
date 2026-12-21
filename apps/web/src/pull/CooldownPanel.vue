<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import ContentCard from "../ui/ContentCard.vue";
import GameIcon from "../ui/GameIcon.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import ShareMeter from "../ui/ShareMeter.vue";
import { usePull } from "./context";

// Long cooldowns the member held ready (damage first), then the job's defensives and when each was used.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName, list } = useFormat();
const { window, review } = usePull();
const MAX_ROWS = 8;
// Held for a tenth of the pull or more is worth a look; a fifth is a clear loss.
const tone = (share: number) =>
  share >= 0.2 ? "bad" : share >= 0.1 ? "hold" : "muted";
const cooldowns = computed(() =>
  props.analysis.cooldowns
    .filter((u) => u.heldMs > 0)
    .sort(
      (a, b) =>
        Number(b.dealsDamage) - Number(a.dealsDamage) || b.heldMs - a.heldMs,
    )
    .slice(0, MAX_ROWS)
    .map((u) => {
      const longest = u.held.reduce((a, b) =>
        b[1] - b[0] > a[1] - a[0] ? b : a,
      );
      return {
        key: u.actionId,
        actionId: u.actionId,
        name: u.actionIds
          .map((id, i) => skillName(id, u.names[i] ?? ""))
          .join(t("nameSep")),
        uses: u.uses,
        possible: u.possible,
        heldMs: u.heldMs,
        share: u.heldMs / (window.value.durationMs || 1),
        longest,
        notes: [
          t("person.recast", { s: u.recastMs / 1000 }),
          u.charges > 1
            ? t("cooldown.chargeCount", { n: u.charges }, u.charges)
            : "",
        ]
          .filter(Boolean)
          .join("・"),
        support: !u.dealsDamage,
        uncertain: u.early > 0 || !u.levelCap,
        early: u.early,
      };
    }),
);
</script>

<template>
  <ContentCard :title="t('person.cooldownTitle')" heading-id="cooldown-title">
    <template #tip>
      <InfoTip :label="t('person.cooldownTip')">
        {{ t("cooldown.basis") }} {{ t("cooldown.data") }}
        {{ t("cooldown.next") }} {{ t("cooldown.role") }}
      </InfoTip>
    </template>
    <div class="pair">
      <section aria-labelledby="cooldown-held">
        <h3 id="cooldown-held" class="sub-title">{{ t("cooldown.title") }}</h3>
        <p v-if="cooldowns.length === 0" class="note">
          {{ t("cooldown.none") }}
        </p>
        <ScrollRegion cards v-else :label="t('cooldown.title')">
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("person.skill") }}</th>
                <th scope="col" class="num">{{ t("person.usedOf") }}</th>
                <th scope="col">{{ t("person.held") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="c in cooldowns" :key="c.key">
                <th scope="row">
                  <span class="skill">
                    <GameIcon
                      :src="actionIcon(c.actionId)"
                      :name="c.name"
                      :size="22"
                    />
                    <span>
                      {{ c.name }}
                      <small
                        >{{ c.notes
                        }}<span v-if="c.support" class="tag">{{
                          t("cooldown.supportTag")
                        }}</span></small
                      >
                    </span>
                  </span>
                </th>
                <td :data-label="t('person.usedOf')" class="num">
                  {{ c.uses }} / {{ c.possible }}
                  <InfoTip
                    v-if="c.uncertain"
                    :label="t('person.uncertainOf', { name: c.name })"
                  >
                    <template v-if="c.early">{{
                      t("cooldown.early", { n: c.early }, c.early)
                    }}</template>
                    {{ t("cooldown.base") }}
                  </InfoTip>
                </td>
                <td :data-label="t('person.held')">
                  <ShareMeter
                    :value="c.share"
                    :tone="tone(c.share)"
                    width="64px"
                  >
                    <button
                      type="button"
                      class="link"
                      :aria-label="
                        t('person.longestAt', {
                          at: elapsed(c.longest[0]),
                          s: seconds(c.longest[1] - c.longest[0]),
                        })
                      "
                      @click="
                        review(analysis.row.player, {
                          fromMs: c.longest[0] - 5000,
                          toMs: c.longest[1] + 5000,
                        })
                      "
                    >
                      {{ seconds(c.heldMs) }}
                    </button>
                  </ShareMeter>
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </section>
      <section aria-labelledby="defensive-title">
        <h3 id="defensive-title" class="sub-title">
          {{ t("person.defensiveTitle") }}
          <InfoTip :label="t('person.defensiveTip')">
            {{ t("person.defensiveBasis") }} {{ t("person.defensiveNext") }}
          </InfoTip>
        </h3>
        <p v-if="analysis.defensives.length === 0" class="note">
          {{
            analysis.pvp ? t("person.defensivePvp") : t("person.noDefensive")
          }}
        </p>
        <ScrollRegion cards v-else :label="t('person.defensiveTitle')">
          <table class="data">
            <thead>
              <tr>
                <th scope="col">{{ t("person.skill") }}</th>
                <th scope="col" class="num">{{ t("person.usedOf") }}</th>
                <th scope="col">{{ t("person.useTimes") }}</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="d in analysis.defensives" :key="d.actionId">
                <th scope="row">
                  <span class="skill">
                    <GameIcon
                      :src="actionIcon(d.actionId)"
                      :name="skillName(d.actionId, d.name)"
                      :size="22"
                    />
                    {{ skillName(d.actionId, d.name) }}
                  </span>
                </th>
                <td
                  :data-label="t('person.usedOf')"
                  class="num"
                  :class="{ muted: d.uses === 0 }"
                >
                  {{ d.uses }} / {{ d.possible ?? "—" }}
                </td>
                <td :data-label="t('person.useTimes')" class="muted wrap">
                  {{ list(d.times.map((at) => elapsed(at))) || "—" }}
                </td>
              </tr>
            </tbody>
          </table>
        </ScrollRegion>
      </section>
    </div>
  </ContentCard>
</template>

<style scoped>
.skill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
}
.pair {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 380px), 1fr));
  align-items: start;
  gap: 12px 24px;
}
section {
  display: grid;
  gap: 8px;
  min-width: 0;
}
small .tag {
  margin-inline-start: 6px;
}
.sub-title {
  display: flex;
  align-items: center;
  gap: 2px;
  margin-top: 4px;
  font: 600 14px var(--font);
}
.wrap {
  white-space: normal;
}
</style>
