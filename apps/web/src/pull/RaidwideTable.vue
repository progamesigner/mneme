<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { RaidwideReport } from "../raidwides";
import ProgressRing from "../ui/ProgressRing.vue";
import ScrollRegion from "../ui/ScrollRegion.vue";
import ShareMeter from "../ui/ShareMeter.vue";
import { usePull } from "./context";

// Enemy actions that hit most of the party, with how low they left HP and which mitigation covered whom.
const { t } = useI18n();
const { number, percent, elapsed, skillName } = useFormat();
const { window, review } = usePull();
// Mitigation covering fewer than half the members hit is shown faded.
const weak = (r: RaidwideReport, count: number) => count * 2 < r.hit;
const coverText = (r: RaidwideReport) =>
  r.coverage
    .map((c) => t("raidwide.count", { name: c.name, n: c.count, hit: r.hit }))
    .join(t("listSep"));
</script>

<template>
  <p v-if="window.raidwides.length === 0" class="note empty">
    {{ t("raidwide.none") }}
  </p>
  <ScrollRegion cards v-else :label="t('raidwide.title')">
    <table class="data">
      <thead>
        <tr>
          <th scope="col">{{ t("raidwide.time") }}</th>
          <th scope="col">{{ t("raidwide.action") }}</th>
          <th scope="col" class="num">{{ t("raidwide.average") }}</th>
          <th scope="col">{{ t("raidwide.lowest") }}</th>
          <th scope="col">{{ t("raidwide.cover") }}</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(r, i) in window.raidwides" :key="i">
          <th scope="row">
            <button
              type="button"
              class="time"
              :aria-label="t('events.jump', { at: elapsed(r.offsetMs) })"
              @click="
                review('team', {
                  fromMs: r.offsetMs - 5000,
                  toMs: r.offsetMs + 5000,
                })
              "
            >
              {{ elapsed(r.offsetMs) }}
            </button>
          </th>
          <td :data-label="t('raidwide.action')">
            {{ skillName(r.actionId, r.action) }}
            <small>{{ t("raidwide.hitCount", { n: r.hit }) }}</small>
          </td>
          <td :data-label="t('raidwide.average')" class="num">
            {{ number(r.damage / r.hit) }}
          </td>
          <td :data-label="t('raidwide.lowest')">
            <ShareMeter
              v-if="r.lowest !== undefined"
              :value="Math.max(0, r.lowest)"
              :tone="r.lowest < 0.3 ? 'bad' : 'good'"
              width="72px"
              >{{
                percent(r.lowest)
              }}</ShareMeter
            >
            <span v-else class="muted">—</span>
          </td>
          <td :data-label="t('raidwide.cover')">
            <span class="visually-hidden">{{ coverText(r) }}</span>
            <span class="cover" aria-hidden="true">
              <span v-if="r.unmitigated" class="tag bad">{{
                t("raidwide.bare")
              }}</span>
              <span
                v-for="c in r.coverage"
                :key="c.id"
                class="chip"
                :class="{ weak: weak(r, c.count) }"
                :title="
                  t('raidwide.count', { name: c.name, n: c.count, hit: r.hit })
                "
              >
                <ProgressRing
                  :value="c.count"
                  :max="r.hit"
                  :label="c.name"
                  :size="14"
                  :thickness="3"
                  :tone="weak(r, c.count) ? 'muted' : 'good'"
                />
                {{ c.name }}
              </span>
            </span>
          </td>
        </tr>
      </tbody>
    </table>
  </ScrollRegion>
</template>

<style scoped>
.empty {
  padding: 16px;
}
.cover {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  min-width: 16em;
  white-space: normal;
}
.chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px 2px 5px;
  border-radius: 999px;
  background: var(--raise);
  font-size: 12px;
}
.chip.weak {
  color: var(--muted);
}
</style>
