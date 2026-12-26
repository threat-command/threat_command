// 2050 player effects (docs/plans/2050-generals-build.md section 3, item 5): what the player upgrades a player owns do to it, derived at the moment of use. A general, a trait card or a bought
// upgrade is a player upgrade whose `playerEffects` name cost and build-time changes by object (`cost`, `buildTime`) and named multipliers a faction mechanic reads (`factors`).
// Nothing here is state: the answer is a pure function of `PlayerState.upgrades` and the content, so it is already in the world hash and in every save. The effects of several upgrades combine
// by product, in upgrade id order (a float product is not associative, and a Set's order is not part of a save). A world whose content writes no `playerEffects` (every Zero Hour pack) answers
// 1 after one lookup per owned upgrade.

import type { PlayerEffectChange, PlayerEffectsDef, PlayerIndex, ReadonlyWorldView, TemplateDef, World } from '../contracts';

type PlayerEffectSource = Pick<ReadonlyWorldView, 'players' | 'content'>;
const NONE: readonly PlayerEffectsDef[] = [];

/** The `playerEffects` of the upgrades the player owns, in upgrade id order. Empty when none of them has any. */
export function ownedPlayerEffects(world: PlayerEffectSource, player: PlayerIndex): readonly PlayerEffectsDef[] {
  const owned = world.players[player]?.upgrades;
  if (owned === undefined) return NONE;
  const ids: string[] = [];
  for (const id of owned) if (world.content.upgrades.get(id)?.playerEffects !== undefined) ids.push(id);
  if (ids.length === 0) return NONE;
  ids.sort();
  return ids.map((id) => world.content.upgrades.get(id)?.playerEffects as PlayerEffectsDef);
}

/** The named per-player multiplier `name`: the product of that factor over the player's owned upgrades, 1 when none names it. A factor that is not a finite number above 0 is ignored. */
export function playerFactor(world: PlayerEffectSource, player: PlayerIndex, name: string): number {
  let product = 1;
  for (const e of ownedPlayerEffects(world, player)) {
    const v = e.factors?.[name];
    if (v !== undefined && Number.isFinite(v) && v > 0) product *= v; // a hand-built factor of 0, below 0 or not a number counts as 1 (the pack validator refuses them)
  }
  return product;
}

/**
 * The named per-player factor `name` for factors where 1 is a real value and absence matters: the product over the owned upgrades that name it (0 allowed), `undefined` when none does. Callers
 * run no float operation on `undefined`, so a world with no naming upgrade hashes as before. A value that is not a finite number of at least 0 is not a naming (the pack validator refuses it).
 */
export function playerFactorNamed(world: PlayerEffectSource, player: PlayerIndex, name: string): number | undefined {
  let product: number | undefined;
  for (const e of ownedPlayerEffects(world, player)) {
    const v = e.factors?.[name];
    if (v !== undefined && Number.isFinite(v) && v >= 0) product = (product ?? 1) * v;
  }
  return product;
}

/** 2050 Total Network: true while the player's power runs, when every unit of theirs counts as linked to the Mesh (`PlayerState.totalNetworkUntil` is the first tick it is over). */
export function networkLinked(world: World, player: PlayerIndex): boolean {
  const until = world.players[player]?.totalNetworkUntil;
  return until !== undefined && world.tick < until;
}

const selects = (c: PlayerEffectChange, template: TemplateDef): boolean =>
  (c.kinds?.some((k) => template.kinds.includes(k)) ?? false) || (c.objects?.includes(template.id) ?? false);

function changeFactor(world: World, player: PlayerIndex, template: TemplateDef, pick: (e: PlayerEffectsDef) => readonly PlayerEffectChange[] | undefined): number {
  let product = 1;
  for (const e of ownedPlayerEffects(world, player)) {
    for (const c of pick(e) ?? []) if (selects(c, template)) product *= (100 + c.percent) / 100;
  }
  return product;
}

/** What the owned upgrades' `playerEffects.cost` multiply a template's cost by (1 when none selects it). `Economy.calcCostToBuild` applies it next to the refinery's `costFactor`. */
export function playerCostFactor(world: World, player: PlayerIndex, template: TemplateDef): number {
  return changeFactor(world, player, template, (e) => e.cost);
}

/** What the owned upgrades' `playerEffects.buildTime` multiply a template's build time by (1 when none selects it). `Economy.calcTimeToBuild` applies it next to `assist.buildTime`. */
export function playerBuildTimeFactor(world: World, player: PlayerIndex, template: TemplateDef): number {
  return changeFactor(world, player, template, (e) => e.buildTime);
}
