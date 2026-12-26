// gen.rules/3 `skirmishAi` entries to the sim's `SkirmishAiDef` (Milestone 6 plan 6.4): the ruleset's seconds become ticks, nothing else
// changes. Pure. The vocabulary of script kinds is WP-A's (`aiplayer/**`) and WP-C's (the importer's compiler); the content compiler only
// converts units and shapes. Spec: docs/components/skirmish-ai.md.

import type { AiScriptDef, AiTeamDef, Difficulty, DoctrineFeature, Roster, SkirmishAiDef, Vec2 } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';

/** A `skirmishAi` entry as a gen.rules/3 pack holds it (structural subset of `SkirmishAiEntryV3`). */
export interface SkirmishAiInput {
  id: string;
  /** 2050 generals: the player upgrade of the general this plan is for (a second entry of the faction `id`); absent: the faction's own plan. */
  general?: string;
  sideInfo: { gatherers: { easy: number; normal: number; hard: number }; baseDefense: string | null; skillSets: readonly (readonly string[])[] };
  buildList: readonly { template: string; pos: Vec2; angleDeg: number; rebuilds: number; initiallyBuilt: boolean; automatic: boolean }[];
  teams: readonly {
    name: string; units: readonly { template: string; min: number; max: number }[]; priority: number; successIncrease: number; failureDecrease: number;
    maxInstances: number; productionCondition: string | null; onCreate: string | null; genericHooks: readonly string[]; initialIdleFrames: number;
    autoReinforce: boolean; recruitable: boolean; executeActionsOnCreate: boolean; aggressiveness: number;
    // gen.rules/3 WP-C additions; a v3 pack written before them lacks the keys, so they are optional here and default to EA's "unset"
    onDestroyed?: string | null; onIdle?: string | null; enemySighted?: string | null; allClear?: string | null; onUnitDestroyed?: string | null;
    attackCommonTarget?: boolean; destroyedThreshold?: number; singleton?: boolean;
  }[];
  scripts: readonly {
    name: string; active: boolean; oneShot: boolean; difficulties: readonly Difficulty[]; subroutine: boolean; delaySeconds: number;
    when: AiScriptDef['when']; then: AiScriptDef['then']; otherwise: AiScriptDef['otherwise'];
  }[];
  objectLists: SkirmishAiDef['objectLists'];
  attackPrioritySets: SkirmishAiDef['attackPrioritySets'];
  unsupported: SkirmishAiDef['unsupported'];
  doctrine?: { features: readonly DoctrineFeature[] };
  scriptOffsets?: 'derived';
  center?: { x: number; y: number };
  radius?: number;
}

/** A roster file's lists (structural subset of `RosterFileV0`). */
export interface RosterInput { objects: readonly string[]; upgrades: readonly string[] }

/**
 * The key of a plan in `content.skirmishAi`: the faction id for the faction's own plan (Standard, and every Zero Hour plan), `<faction id>|<general upgrade id>` for the plan of a computer player
 * that owns that general's upgrade (docs/plans/2050-ai-roster-d2.md). The controller looks the second up first and plays the first when a general has none.
 */
export const aiPlanKey = (faction: string, general?: string): string => (general === undefined ? faction : `${faction}|${general}`);

export function compileSkirmishAi(list: readonly SkirmishAiInput[] | undefined): Map<string, SkirmishAiDef> {
  const out = new Map<string, SkirmishAiDef>();
  for (const e of list ?? []) {
    const teams: AiTeamDef[] = e.teams.map((t) => ({
      name: t.name,
      units: t.units.map((u) => ({ template: u.template, min: u.min, max: u.max })),
      priority: t.priority,
      successIncrease: t.successIncrease,
      failureDecrease: t.failureDecrease,
      maxInstances: t.maxInstances,
      productionCondition: t.productionCondition,
      onCreate: t.onCreate,
      genericHooks: [...t.genericHooks],
      initialIdleTicks: t.initialIdleFrames,
      autoReinforce: t.autoReinforce,
      recruitable: t.recruitable,
      executeActionsOnCreate: t.executeActionsOnCreate,
      aggressiveness: t.aggressiveness,
      onDestroyed: t.onDestroyed ?? null,
      onIdle: t.onIdle ?? null,
      enemySighted: t.enemySighted ?? null,
      allClear: t.allClear ?? null,
      onUnitDestroyed: t.onUnitDestroyed ?? null,
      attackCommonTarget: t.attackCommonTarget ?? false,
      destroyedThreshold: t.destroyedThreshold ?? 0,
      singleton: t.singleton ?? false,
    }));
    const scripts: AiScriptDef[] = e.scripts.map((s) => ({
      name: s.name,
      active: s.active,
      oneShot: s.oneShot,
      difficulties: [...s.difficulties],
      subroutine: s.subroutine,
      delayTicks: s.delaySeconds * TICKS_PER_SECOND,
      when: s.when,
      then: s.then,
      otherwise: s.otherwise,
    }));
    out.set(aiPlanKey(e.id, e.general), {
      faction: e.id,
      ...(e.general === undefined ? {} : { general: e.general }),
      sideInfo: { gatherers: { ...e.sideInfo.gatherers }, baseDefense: e.sideInfo.baseDefense, skillSets: e.sideInfo.skillSets.map((s) => [...s]) },
      buildList: e.buildList.map((b) => ({ template: b.template, pos: { x: b.pos.x, y: b.pos.y }, angleDeg: b.angleDeg, rebuilds: b.rebuilds, initiallyBuilt: b.initiallyBuilt, automatic: b.automatic })),
      teams,
      scripts,
      objectLists: e.objectLists,
      attackPrioritySets: e.attackPrioritySets,
      unsupported: e.unsupported,
      ...(e.doctrine === undefined ? {} : { doctrine: { features: [...e.doctrine.features] } }),
      ...(e.scriptOffsets === undefined ? {} : { scriptOffsets: e.scriptOffsets }),
      ...(e.center === undefined ? {} : { center: { x: e.center.x, y: e.center.y } }),
      ...(e.radius === undefined ? {} : { radius: e.radius }),
    });
  }
  return out;
}

/** The roster filter of a ruleset (decision M6-D4), or null for none. */
export function compileRoster(input: RosterInput | undefined): Roster | null {
  if (input === undefined) return null;
  return { objects: new Set(input.objects), upgrades: new Set(input.upgrades) };
}
