// The player's production cost changes by kind (EA `Player::addKindOfProductionCostChange` / `removeKindOfProductionCostChange` / `getProductionCostChangeBasedOnKindOf`, Player.cpp:3824-3891).
// The Oil Refinery's `CostModifierUpgrade` adds "-10% for vehicles" to its owner; `Economy.calcCostToBuild` multiplies a template's cost by `costFactor`.
// EA keeps one entry per distinct (kind set, percent) with a reference count, so two refineries owned by one player do NOT stack: the second only raises the count.
// Spec: docs/components/tech-buildings.md.

import type { PlayerIndex, World } from '../contracts';

interface Change { readonly kindOf: readonly string[]; readonly percent: number; ref: number }

/** Save/load stage 2: per-world state (`World.persistent`). */
function tableOf(world: World, player: PlayerIndex): Change[] {
  const all = world.persistent('tech.costChanges', () => new Map<PlayerIndex, Change[]>());
  let list = all.get(player);
  if (list === undefined) {
    list = [];
    all.set(player, list);
  }
  return list;
}

const same = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && a.every((k, i) => k === b[i]);

/** `percent` is a fraction (-0.1 = ten percent cheaper). */
export function addCostChange(world: World, player: PlayerIndex, kindOf: readonly string[], percent: number): void {
  const list = tableOf(world, player);
  const hit = list.find((c) => c.percent === percent && same(c.kindOf, kindOf));
  if (hit !== undefined) hit.ref++;
  else list.push({ kindOf: [...kindOf], percent, ref: 1 });
}

export function removeCostChange(world: World, player: PlayerIndex, kindOf: readonly string[], percent: number): void {
  const list = tableOf(world, player);
  const i = list.findIndex((c) => c.percent === percent && same(c.kindOf, kindOf));
  if (i < 0) return;
  const c = list[i] as Change;
  c.ref--;
  if (c.ref === 0) list.splice(i, 1);
}

/** EA `getProductionCostChangeBasedOnKindOf`: the product of (1 + percent) over the changes whose kinds the template has any of; 1 when there are none. */
export function costFactor(world: World, player: PlayerIndex, kinds: readonly string[]): number {
  const list = world.persistent('tech.costChanges', () => new Map<PlayerIndex, Change[]>()).get(player);
  if (list === undefined) return 1;
  let f = 1;
  for (const c of list) if (c.kindOf.some((k) => kinds.includes(k))) f *= 1 + c.percent;
  return f;
}

/** The table for the debug overlay and tests: kinds, percent and reference count per entry. */
export function costChangesOf(world: World, player: PlayerIndex): readonly { kindOf: readonly string[]; percent: number; ref: number }[] {
  return (world.persistent('tech.costChanges', () => new Map<PlayerIndex, Change[]>()).get(player) ?? []).map((c) => ({ kindOf: c.kindOf, percent: c.percent, ref: c.ref }));
}
