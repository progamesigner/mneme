<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { Finding } from "../team";
import { killingBlow } from "../timeline";
import KeyCard from "../ui/KeyCard.vue";
import SectionTitle from "../ui/SectionTitle.vue";
import { usePull, usePullText } from "./context";

// The pull's headline problems as key cards, each with one way in (death recap, raidwide tab, member).
defineProps<{ findings: readonly Finding[] }>();
const emit = defineEmits<{ raidwides: [] }>();
const { t } = useI18n();
const { number, elapsed, seconds, percent } = useFormat();
const { label, showDeath, openPerson } = usePull();
const { jobOf, recapName } = usePullText();
const view = (f: Finding) => {
  if (f.kind === "death") {
    const b = killingBlow(f.death);
    return {
      tone: "bad" as const,
      kicker: t("finding.kickerDeath"),
      title: t("finding.death", {
        at: elapsed(f.death.offsetMs),
        player: label(f.death.player),
        job: jobOf(f.death.player),
      }),
      detail: b
        ? t("finding.blow", { action: recapName(b), damage: number(b.damage) })
        : t("finding.noBlow"),
      action: t("finding.toRecap"),
      dialog: true,
    };
  }
  if (f.kind === "raidwide")
    return {
      tone: "hold" as const,
      kicker: t("finding.kickerRaidwide"),
      title: t("finding.raidwide", { n: f.count }, f.count),
      detail: t("finding.firstAt", { at: elapsed(f.offsetMs) }),
      action: t("finding.toRaidwides"),
      dialog: false,
    };
  if (f.kind === "burst")
    return {
      tone: "accent" as const,
      kicker: t("finding.kickerBurst"),
      title: t(
        "finding.burst",
        { player: label(f.player), n: f.missed },
        f.missed,
      ),
      detail: t("finding.burstDetail"),
      action: t("finding.toPerson"),
      dialog: false,
    };
  return {
    tone: "accent" as const,
    kicker: t("finding.kickerGcd"),
    title: t("finding.gcd", { player: label(f.player), s: seconds(f.idleMs) }),
    detail: t("finding.uptime", { p: percent(f.uptime) }),
    action: t("finding.toPerson"),
    dialog: false,
  };
};
const act = (f: Finding) => {
  if (f.kind === "death") showDeath(f.deathIndex);
  else if (f.kind === "raidwide") emit("raidwides");
  else openPerson(f.player);
};
</script>

<template>
  <section class="findings" aria-labelledby="findings-title">
    <SectionTitle id="findings-title" :title="t('finding.title')" />
    <p v-if="findings.length === 0" class="note">{{ t("finding.none") }}</p>
    <div v-else class="grid">
      <KeyCard
        v-for="(f, i) in findings"
        :key="i"
        v-bind="view(f)"
        @act="act(f)"
      />
    </div>
  </section>
</template>

<style scoped>
.findings {
  display: grid;
  gap: 12px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr));
  gap: 12px;
}
</style>
