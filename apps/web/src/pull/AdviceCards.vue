<script setup lang="ts">
import { useI18n } from "vue-i18n";
import type { CooldownUse } from "../cooldowns";
import { useFormat } from "../format";
import type { Advice, PersonalAnalysis } from "../personal";
import InfoTip from "../ui/InfoTip.vue";
import KeyCard from "../ui/KeyCard.vue";
import SectionTitle from "../ui/SectionTitle.vue";
import { usePull } from "./context";

// The few stretches most worth a second look for one member, each with what to try next and a jump to it.
const props = defineProps<{ analysis: PersonalAnalysis }>();
const { t } = useI18n();
const { elapsed, seconds, skillName } = useFormat();
const { window, review, showDeath } = usePull();
const cooldownName = (u: CooldownUse) =>
  u.actionIds
    .map((id, i) => skillName(id, u.names[i] ?? ""))
    .join(t("nameSep"));
const view = (a: Advice) => {
  const end = window.value.durationMs ?? 0;
  if (a.kind === "death")
    return {
      tone: "bad" as const,
      kicker: t("advice.kindDeath"),
      title: t("advice.deathWhat", {
        at: elapsed(a.fromMs),
        back:
          a.toMs < end
            ? t("advice.deathBack", { s: seconds(a.scoreMs) })
            : t("advice.deathNever", { s: seconds(a.scoreMs) }),
        count:
          a.count > 1 ? t("advice.deathCount", { n: a.count }, a.count) : "",
      }),
      basis: t("advice.deathBasis"),
      next: t("advice.deathNext"),
      uncertain: false,
    };
  if (a.kind === "idle")
    return {
      tone: "warn" as const,
      kicker: t("idle.title"),
      title: t("advice.idleWhat", {
        at: elapsed(a.fromMs),
        s: seconds(a.scoreMs),
        weave: a.weave
          ? t(
              "advice.idleWeave",
              { weaves: a.weave.weaves, allowed: a.weave.allowed },
              a.weave.weaves,
            )
          : "",
        count:
          a.count > 1 ? t("advice.idleCount", { n: a.count }, a.count) : "",
      }),
      basis: t("advice.idleBasis"),
      next: t("idle.next"),
      uncertain: false,
    };
  const u = a.cooldown;
  return {
    tone: "accent" as const,
    kicker: t("cooldown.title"),
    title: t(
      "advice.cooldownWhat",
      {
        name: u ? cooldownName(u) : "",
        at: elapsed(a.fromMs),
        s: seconds(a.scoreMs),
        used:
          a.toMs < end ? t("advice.cooldownUsed") : t("advice.cooldownNever"),
        uses: u?.uses ?? 0,
        possible: u?.possible ?? 0,
      },
      u?.uses ?? 0,
    ),
    basis: t("advice.cooldownBasis"),
    next: t("advice.cooldownNext"),
    uncertain: (u?.early ?? 0) > 0 || !u?.levelCap,
  };
};
</script>

<template>
  <section class="advice" aria-labelledby="advice-title">
    <SectionTitle id="advice-title" :title="t('advice.title')" />
    <p v-if="analysis.advice.length === 0" class="note">
      {{ t("advice.none") }}
    </p>
    <div v-else class="grid">
      <KeyCard
        v-for="a in analysis.advice"
        :key="a.kind"
        :tone="view(a).tone"
        :kicker="view(a).kicker"
        :title="view(a).title"
        :detail="t('advice.next', { text: view(a).next })"
        :action="
          t('advice.review', { from: elapsed(a.fromMs), to: elapsed(a.toMs) })
        "
        @act="review(props.analysis.row.player, a)"
      >
        <template #tip>
          <InfoTip :label="t('advice.basisTip')">
            {{ view(a).basis }}
            <template v-if="view(a).uncertain">{{
              t("advice.uncertain")
            }}</template>
          </InfoTip>
        </template>
        <p v-if="a.deathIndex !== undefined" class="extra">
          <button
            type="button"
            class="link"
            aria-haspopup="dialog"
            @click="showDeath(a.deathIndex)"
          >
            {{ t("advice.recap") }}
          </button>
        </p>
      </KeyCard>
    </div>
  </section>
</template>

<style scoped>
.advice {
  display: grid;
  gap: 12px;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 280px), 1fr));
  gap: 12px;
}
.extra {
  margin: 0;
  font-size: 13px;
}
</style>
