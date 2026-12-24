<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { heldCooldowns } from "../cooldowns";
import { useFormat } from "../format";
import { actionIcon } from "../icons";
import type { PersonalAnalysis } from "../personal";
import { usePull } from "../pull/context";
import { eventSpan } from "../pull/event-span";
import DataTable from "../ui/DataTable.vue";
import EstimateMark from "../ui/EstimateMark.vue";
import GameIcon from "../ui/GameIcon.vue";
import InfoTip from "../ui/InfoTip.vue";
import SectionHead from "../ui/SectionHead.vue";
import ShareMeter from "../ui/ShareMeter.vue";
import TimeButton from "../ui/TimeButton.vue";
import { usePartTips } from "./part-tips";

// Long held cooldowns that are not defensives, and the job's defensives with when each was used.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const tips = usePartTips();
const { elapsed, seconds, skillName } = useFormat();
const { window, review } = usePull();
const MAX_ROWS = 8;
// Held for a tenth of the pull or more is worth a look; a fifth is a clear loss.
const tone = (share: number) =>
  share >= 0.2 ? "bad" : share >= 0.1 ? "hold" : "muted";
const cooldowns = computed(() =>
  heldCooldowns(props.analysis.cooldowns, props.analysis.defensives)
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
          .join(t("partSep")),
        support: !u.dealsDamage,
        // Early uses or base table values make the possible uses and the time held a guess.
        estimate: u.early > 0 || !u.levelCap,
        early: u.early,
        levelCap: u.levelCap,
        cells: { held: { tone: "held" } },
      };
    }),
);
const defensives = computed(() =>
  props.analysis.defensives.map((d) => ({
    ...d,
    key: d.actionId,
    cells: {
      uses: {
        text: `${d.uses} / ${d.possible ?? "—"}`,
        tone: d.uses === 0 ? "muted" : undefined,
      },
      times: { tone: "muted" },
    },
  })),
);
</script>

<template>
  <div class="cooldowns">
    <div class="pair">
      <section class="part" aria-labelledby="cooldown-held">
        <SectionHead
          id="cooldown-held"
          :tip-label="t('person.cooldownTip')"
          :parts="tips.cooldown()"
          >{{
            t("cooldown.title")
          }}</SectionHead
        >
        <p v-if="cooldowns.length === 0" class="note">
          {{ t("cooldown.none") }}
        </p>
        <DataTable
          v-else
          :label="t('cooldown.title')"
          :columns="[
            { key: 'skill', label: t('person.skill') },
            { key: 'uses', label: t('person.usedOf'), num: true },
            { key: 'held', label: t('person.held') },
          ]"
          :rows="cooldowns"
        >
          <template #skill="{ row: c }">
            <span class="skill">
              <GameIcon
                :src="actionIcon(c.actionId)"
                :name="c.name"
                :size="22"
              />
              <span class="name">
                <span class="label">{{ c.name }}</span>
                <small
                  >{{ c.notes
                  }}<span v-if="c.support" class="tag">{{
                    t("cooldown.supportTag")
                  }}</span></small
                >
              </span>
            </span>
          </template>
          <template #uses="{ row: c }">
            <EstimateMark v-if="c.estimate"
              >{{ c.uses }} / {{ c.possible }}</EstimateMark
            >
            <template v-else>{{ c.uses }} / {{ c.possible }}</template>
            <InfoTip
              v-if="c.estimate"
              :label="t('person.uncertainOf', { name: c.name })"
            >
              <template v-if="c.early">{{
                t("cooldown.early", { n: c.early }, c.early)
              }}</template>
              <template v-if="!c.levelCap">{{ t("cooldown.base") }}</template>
            </InfoTip>
          </template>
          <template #held="{ row: c }">
            <ShareMeter :value="c.share" :tone="tone(c.share)" width="64px">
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
                <EstimateMark v-if="c.estimate">{{
                  seconds(c.heldMs)
                }}</EstimateMark>
                <template v-else>{{ seconds(c.heldMs) }}</template>
              </button>
            </ShareMeter>
          </template>
        </DataTable>
      </section>
      <section class="part" aria-labelledby="defensive-title">
        <SectionHead
          id="defensive-title"
          :tip-label="t('person.defensiveTip')"
          :parts="tips.defensive()"
          >{{
            t("person.defensiveTitle")
          }}</SectionHead
        >
        <p v-if="analysis.defensives.length === 0" class="note">
          {{
            analysis.pvp ? t("person.defensivePvp") : t("person.noDefensive")
          }}
        </p>
        <DataTable
          v-else
          :label="t('person.defensiveTitle')"
          :columns="[
            { key: 'skill', label: t('person.skill') },
            { key: 'uses', label: t('person.usedOf'), num: true },
            { key: 'times', label: t('person.useTimes') },
          ]"
          :rows="defensives"
        >
          <template #skill="{ row: d }">
            <span class="skill">
              <GameIcon
                :src="actionIcon(d.actionId)"
                :name="skillName(d.actionId, d.name)"
                :size="22"
              />
              <span class="name"
                ><span class="label">{{
                  skillName(d.actionId, d.name)
                }}</span></span
              >
            </span>
          </template>
          <template #times="{ row: d }">
            <span v-if="d.times.length" class="time-list">
              <TimeButton
                v-for="(at, i) in d.times"
                :key="i"
                :from-ms="at"
                precise
                @pick="
                  review(
                    analysis.row.player,
                    eventSpan(
                      { kind: 'use', offsetMs: at },
                      window.durationMs ?? Number.POSITIVE_INFINITY,
                    ),
                  )
                "
              />
            </span>
            <template v-else>—</template>
          </template>
        </DataTable>
      </section>
    </div>
  </div>
</template>

<style scoped>
/* Side by side only when each table has room for its last column whole; else one above the other. */
.cooldowns {
  container-type: inline-size;
}
.pair {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
  gap: 16px 24px;
}
@container (width >= 960px) {
  .pair {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
.part {
  display: grid;
  gap: 8px;
  min-width: 0;
}
.skill {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
}
.name {
  display: grid;
  white-space: normal;
}
/* A name keeps one line up to 40% of the table; the times beside it wrap instead. */
.label {
  inline-size: max-content;
  max-inline-size: 40cqi;
}
/* A card has the row's whole width: the name wraps only when it does not fit there. */
@container data-table (width < 440px) {
  .label {
    inline-size: auto;
    max-inline-size: none;
  }
}
.name small {
  color: var(--muted);
  font-size: 12px;
}
small .tag {
  margin-inline-start: 6px;
}
.cooldowns :deep(.held) {
  white-space: nowrap;
}
</style>
