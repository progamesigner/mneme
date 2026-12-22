<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import { personalAnalysis } from "../personal";
import { type Finding, findingSpan } from "../team";
import { killingBlow } from "../timeline";
import KeyCard from "../ui/KeyCard.vue";
import SectionTitle from "../ui/SectionTitle.vue";
import { usePull, usePullText } from "./context";

// The pull's headline problems as key cards: pressing a card selects its stretch on the timeline (pressed: the card
// whose stretch is selected); each card's link is the one way elsewhere (death recap, raidwide events, member).
defineProps<{ findings: readonly Finding[]; pressed: number | undefined }>();
const emit = defineEmits<{
  raidwides: [];
  pick: [index: number, span: { fromMs: number; toMs: number }];
}>();
const { t } = useI18n();
const { number, elapsed, seconds, percent } = useFormat();
const { window, label, showDeath, openPerson } = usePull();
const spanOf = (f: Finding) =>
  findingSpan(
    f,
    f.kind === "burst" || f.kind === "gcd"
      ? personalAnalysis(window.value, f.player)
      : undefined,
  );
const { jobOf, recapName } = usePullText();
const view = (f: Finding) => {
  if (f.kind === "death") {
    const b = killingBlow(f.death);
    return {
      tone: "bad" as const,
      mark: "death" as const,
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
      mark: "bare" as const,
      kicker: t("finding.kickerRaidwide"),
      title: t("finding.raidwide", { n: f.count }, f.count),
      detail: t("finding.firstAt", { at: elapsed(f.offsetMs) }),
      action: t("finding.toEvents"),
      dialog: false,
    };
  if (f.kind === "burst")
    return {
      tone: "accent" as const,
      mark: "buff" as const,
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
        :from-ms="spanOf(f)?.fromMs"
        :to-ms="spanOf(f)?.toMs"
        :pressed="pressed === i"
        @act="act(f)"
        @pick="emit('pick', i, spanOf(f) ?? { fromMs: 0, toMs: 0 })"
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
