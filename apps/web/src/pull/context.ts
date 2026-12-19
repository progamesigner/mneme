import { type ComputedRef, type InjectionKey, inject } from "vue";
import { useI18n } from "vue-i18n";
import { useFormat } from "../format";
import type { DeathSource, FileWindow, RecapReport } from "../report";

export type Span = Readonly<{ fromMs: number; toMs: number }>;

// What every part of the pull page shares: the shown window, player labels and the page's jumps.
export type PullContext = Readonly<{
  window: ComputedRef<FileWindow>;
  label: (player: number) => string;
  // Focus the timeline on a stretch, for the team or one player.
  review: (player: number | "team", span: Span) => void;
  showDeath: (index: number) => void;
  openPerson: (player: number) => void;
}>;
export const PULL: InjectionKey<PullContext> = Symbol("pull");

export function usePull(): PullContext {
  const context = inject(PULL);
  if (!context) throw Error("usePull outside the pull page");
  return context;
}

// Text helpers over the shown window, shared by the pull page's parts.
export function usePullText() {
  const { window, label } = usePull();
  const { t } = useI18n();
  const { number, percent, skillName, jobName, npcName } = useFormat();
  const rowOf = (player: number) =>
    window.value.rows.find((r) => r.player === player);
  const abbreviationOf = (player: number) =>
    rowOf(player)?.abbreviation ?? "unknown";
  return {
    rowOf,
    abbreviationOf,
    jobOf: (player: number) => jobName(abbreviationOf(player)),
    sourceText: (source: DeathSource) =>
      source.kind === "enemy"
        ? npcName(source.name, source.owner)
        : source.kind === "player"
          ? label(source.player)
          : t("notRecorded"),
    recapName: (e: RecapReport) =>
      e.kind === "dot"
        ? t("recap.dot")
        : e.kind === "hot"
          ? t("recap.hot")
          : skillName(e.actionId, e.name),
    hpText: (e: RecapReport) =>
      e.hp === undefined
        ? "—"
        : e.maxHp
          ? `${number(e.hp)}（${percent(e.hp / e.maxHp)}）`
          : number(e.hp),
    // Damage per second over the window's DPS denominator.
    perSecond: (damage: number) =>
      window.value.durationMs ? damage / (window.value.durationMs / 1000) : 0,
    deathCount: (player: number) =>
      window.value.deaths.filter((d) => d.player === player).length,
    // The first revive of a death's player after it and before that player's next death.
    reviveOf: (i: number) => {
      const w = window.value;
      const death = w.deaths[i];
      if (!death) return undefined;
      const next = w.deaths.find(
        (d, j) => j > i && d.player === death.player,
      )?.offsetMs;
      const revive = w.revives.find(
        (r) =>
          r.player === death.player &&
          r.offsetMs >= death.offsetMs &&
          (next === undefined || r.offsetMs < next),
      );
      if (!revive) return undefined;
      const s = ((revive.offsetMs - death.offsetMs) / 1000).toFixed(1);
      return revive.raiser === undefined
        ? t("revive.after", { s })
        : t("revive.afterBy", { s, raiser: label(revive.raiser) });
    },
  };
}
