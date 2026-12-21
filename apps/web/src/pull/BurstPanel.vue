<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import type { BurstCell } from "../burst";
import { useFormat } from "../format";
import type { PersonalAnalysis } from "../personal";
import ContentCard from "../ui/ContentCard.vue";
import InfoTip from "../ui/InfoTip.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import { usePull } from "./context";

// Party burst windows down, the member's burst statuses across: on time, late or missed in each.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName } = useFormat();
const { review } = usePull();
const table = computed(() => props.analysis.burstRows);
const potionsMissed = computed(
  () => props.analysis.burst?.potions.filter((p) => p.coveredMs === 0) ?? [],
);
const cell = (c: BurstCell) => {
  if (c.kind === "hit") return { tone: "good", text: `✓ ${elapsed(c.atMs)}` };
  if (c.kind === "late")
    return { tone: "hold", text: t("burst.late", { s: seconds(c.lateMs) }) };
  if (c.kind === "miss")
    return {
      tone: "bad",
      text:
        c.atMs === undefined
          ? `✗ ${t("burst.unused")}`
          : `✗ ${t("burst.usedAt", { at: elapsed(c.atMs) })}`,
    };
  return { tone: "muted", text: "—" };
};
</script>

<template>
  <ContentCard :title="t('burst.title')" heading-id="burst-title">
    <template #tip>
      <InfoTip :label="t('person.burstTip')">{{ t("burst.basis") }}</InfoTip>
    </template>
    <p v-if="!table" class="note">
      {{
        analysis.pvp
          ? t("burst.pvp")
          : t("burst.synced", { level: analysis.row.level ?? 0 })
      }}
    </p>
    <p v-else-if="table.rows.length === 0" class="note">
      {{ t("burst.none") }}
    </p>
    <template v-else>
      <ScrollRegion cards :label="t('burst.title')">
        <table class="data">
          <thead>
            <tr>
              <th scope="col">{{ t("burst.window") }}</th>
              <th v-for="s in table.statuses" :key="s.effectId" scope="col">
                {{ s.actionId ? skillName(s.actionId, s.name) : s.name }}
              </th>
              <th scope="col">{{ t("burst.potionColumn") }}</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="r in table.rows" :key="r.fromMs">
              <th scope="row">
                <button
                  type="button"
                  class="time"
                  :aria-label="t('events.jump', { at: elapsed(r.fromMs) })"
                  @click="review(analysis.row.player, r)"
                >
                  {{ elapsed(r.fromMs) }}
                </button>
              </th>
              <td
                :data-label="
                  table.statuses[i]?.actionId
                    ? skillName(
                        table.statuses[i].actionId,
                        table.statuses[i].name,
                      )
                    : table.statuses[i]?.name
                "
                v-for="(c, i) in r.cells"
                :key="i"
                :class="cell(c).tone"
              >
                {{ cell(c).text }}
              </td>
              <td
                :data-label="t('burst.potionColumn')"
                :class="r.potion.kind === 'hit' ? 'good' : 'muted'"
              >
                {{
                  r.potion.kind === "hit" ? `✓ ${elapsed(r.potion.atMs)}` : "—"
                }}
              </td>
            </tr>
          </tbody>
        </table>
      </ScrollRegion>
      <p v-for="p in potionsMissed" :key="p.fromMs" class="note">
        {{
          p.nearest === undefined
            ? t("burst.potionAlone", { name: p.name, at: elapsed(p.fromMs) })
            : t("burst.potionMiss", {
                name: p.name,
                at: elapsed(p.fromMs),
                buff: p.nearest.name,
                buffAt: elapsed(Math.max(0, p.fromMs + p.nearest.offsetMs)),
              })
        }}
      </p>
      <p v-if="analysis.burst?.skipped" class="note">
        {{
          t(
            "burst.skipped",
            { n: analysis.burst.skipped },
            analysis.burst.skipped,
          )
        }}
      </p>
    </template>
  </ContentCard>
</template>

<style scoped>
td.good {
  color: var(--good);
  font-weight: 600;
}
td.hold {
  color: var(--hold);
  font-weight: 600;
}
td.bad {
  color: var(--bad);
  font-weight: 600;
}
td.muted {
  color: var(--muted);
}
</style>
