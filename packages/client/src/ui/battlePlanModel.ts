// The active battle-plan badge of the HUD (Milestone 6b plan 7): the plan of the local player's Strategy Centers, from the `battlePlanChanged` events (the sim's own answer).
import type { BattlePlanKind, SimEvent } from '@threat-command/sim';
import { PLAN_LABELS } from './powerModel';

export interface PlanBadge { plan: BattlePlanKind; label: string }

/** The player's badge after `events`: the last `battlePlanChanged` of `player` wins; a null plan clears it. `previous` is the badge before. */
export function planBadgeAfter(previous: PlanBadge | null, events: readonly SimEvent[], player: number): PlanBadge | null {
  let out = previous;
  for (const e of events) {
    if (e.type !== 'battlePlanChanged' || e.player !== player) continue;
    out = e.plan === null ? null : { plan: e.plan, label: PLAN_LABELS[e.plan] };
  }
  return out;
}

/** The state a doctrine button shows from the player's battle plan: `lit` when its plan is active, `pending` when chosen and not yet active. */
export function planButtonState(plan: BattlePlanKind | null, state: { active: BattlePlanKind | null; pending: BattlePlanKind | null } | null | undefined): { lit: boolean; pending: boolean } {
  if (plan === null || state === null || state === undefined) return { lit: false, pending: false };
  return { lit: state.active === plan, pending: state.pending === plan };
}

/** The numbers a doctrine's words are made of, all read from the ruleset (the `battlePlan` module's config and the game-wide weapon bonuses). */
export interface DoctrineNumbers {
  /** Percent of weapon range a plan's weapon bonus gives (125 = +25%); null when the ruleset has none. */
  rangePercent: number | null;
  armorScalar: number;
  sightScalar: number;
  centerHealthScalar: number;
  centerSightScalar: number;
  detectsStealth: boolean;
  unpackSeconds: Record<BattlePlanKind, number>;
  pauseSeconds: number;
}

const pct = (scalar: number): number => Math.round(Math.abs(scalar - 1) * 100);
const times = (n: number): string => (Number.isInteger(n) ? `x${n}` : `x${n.toFixed(1)}`);

/** What a plan does, in words, from the ruleset's numbers: Siege range; Fortify less damage taken and a sturdier centre; Hunt more sight, a wider centre view and stealth detection. */
export function doctrineEffects(plan: BattlePlanKind, n: DoctrineNumbers, centre = 'Ops Center'): string {
  switch (plan) {
    case 'bombardment': return n.rangePercent === null ? 'weapon range up' : `weapon range +${Math.round(n.rangePercent - 100)}%`;
    case 'holdTheLine': return `units take ${pct(n.armorScalar)}% less damage${n.centerHealthScalar !== 1 ? `, ${centre} health ${times(n.centerHealthScalar)}` : ''}`;
    case 'searchAndDestroy': return `unit sight +${pct(n.sightScalar)}%${n.centerSightScalar !== 1 ? `, ${centre} sight ${times(n.centerSightScalar)}` : ''}${n.detectsStealth ? ' and it detects stealth' : ''}`;
  }
}

/** The tooltip of a doctrine button: its effects and the time it takes. */
export function doctrineTip(plan: BattlePlanKind, n: DoctrineNumbers, centre = 'Ops Center'): string {
  const effects = doctrineEffects(plan, n, centre);
  return `${effects.charAt(0).toUpperCase()}${effects.slice(1)}. Takes ${n.unpackSeconds[plan]} s to set up; changing doctrine stops your units for ${n.pauseSeconds} s.`;
}

/** The HUD notice when a doctrine is chosen: its effects, the time until it is active and, when another is active, the pause. */
export function doctrineNotice(name: string, plan: BattlePlanKind, n: DoctrineNumbers, switching: boolean): string {
  const wait = n.unpackSeconds[plan] + (switching ? n.unpackSeconds[plan] : 0);
  return `${name} doctrine: ${doctrineEffects(plan, n)} — active in ${wait} s${switching ? `; units pause ${n.pauseSeconds} s while switching` : ''}`;
}

/** The numbers from the ruleset's documents: the `battlePlan` component of the object that has one, and the game-wide `battlePlanBombardment` range row. Null with no such object. */
export function doctrineNumbersFrom(
  objects: readonly { components?: readonly { type: string; config?: unknown }[] }[],
  weaponBonuses: readonly { condition: string; field: string; percent?: number; multiplier?: number }[],
): DoctrineNumbers | null {
  for (const o of objects) {
    const c = o.components?.find((k) => k.type === 'battlePlan')?.config as Record<string, unknown> | undefined;
    if (c === undefined) continue;
    const num = (k: string, d: number): number => (typeof c[k] === 'number' ? (c[k] as number) : d);
    const sec = (k: string): number => Math.round(num(k, 0) / 100) / 10;
    const row = weaponBonuses.find((b) => b.condition === 'battlePlanBombardment' && b.field === 'range');
    return {
      rangePercent: row === undefined ? null : row.percent ?? (row.multiplier === undefined ? null : row.multiplier * 100),
      armorScalar: num('holdTheLinePlanArmorDamageScalar', 1), sightScalar: num('searchAndDestroyPlanSightRangeScalar', 1),
      centerHealthScalar: num('strategyCenterHoldTheLineMaxHealthScalar', 1), centerSightScalar: num('strategyCenterSearchAndDestroySightRangeScalar', 1),
      detectsStealth: c['strategyCenterSearchAndDestroyDetectsStealth'] === true,
      unpackSeconds: { bombardment: sec('bombardmentPlanAnimationTimeMs'), holdTheLine: sec('holdTheLinePlanAnimationTimeMs'), searchAndDestroy: sec('searchAndDestroyPlanAnimationTimeMs') },
      pauseSeconds: sec('battlePlanChangeParalyzeTimeMs'),
    };
  }
  return null;
}
