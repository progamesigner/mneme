import { useI18n } from "vue-i18n";

// The explanations of the person page's parts, one paragraph each, shared by their tables and timeline rows.
export function usePartTips() {
  const { t, tm, rt } = useI18n();
  const rule = (key: string) =>
    (tm(`rotation.rules.${key}`) as unknown as string[]).map((p) => rt(p));
  return {
    rule,
    ruleLabel: (title: string) => t("rotation.ruleTip", { title }),
    cooldown: () => [
      t("partTip.cooldown.what"),
      t("partTip.cooldown.defensives"),
      t("partTip.cooldown.uses"),
      t("partTip.cooldown.data"),
      t("cooldown.next"),
    ],
    defensive: () => [t("partTip.defensive.what"), t("person.defensiveNext")],
    // The timed-resource and no-source lines only when the table has such a gauge or note.
    gauge: (timer: boolean, shortfall: boolean) =>
      [
        t("partTip.gauge.estimate"),
        t("partTip.gauge.reset"),
        timer ? t("partTip.gauge.timer") : "",
        shortfall ? t("partTip.gauge.shortfall") : "",
        t("partTip.gauge.source"),
        t("person.gaugeNext"),
      ].filter(Boolean),
  };
}
