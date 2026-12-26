// Owner: 2050 (Null Directive, docs/plans/2050-originality.md section 15). `powerUpkeep`: a living object draws `draw` power from its owner for as long as it lives (a negative draw
// supplies that much instead: the Herald). Spec: docs/components/power-upkeep.md.
//
//   - The draw starts when the object is complete (made by a factory, placed, or finished construction) and stops when it dies (`onDie`, not the later destruction), is destroyed or sold, and
//     moves to the new owner on a capture (`releaseEconomy` / `reacquireEconomy`, the economy contributor seam). A contained object keeps drawing: it is alive.
//   - Upkeep follows the faction, not the owner (FI-6c-3, docs/components/power-upkeep.md "Who pays"): the draw is taken only while the object's current owner's faction runs upkeep, which is
//     a faction whose data gives `brownoutTiers` (the Null Directive's). A Null Directive machine that Fray holds through Override draws nothing from Fray and nothing from anyone.
//   - A tiered brown-out (`PlayerState.brownoutTier`, player/economy.ts) at tier 2 or above sets the weapon-bonus condition `brownout` on every object that carries this component
//     (the game data row `brownout` / `rateOfFire` gives the multiplier); recovery clears it at once. An object made or captured during a tier-2 brown-out gets it on start.

import type { PowerUpkeepConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, DeathInfo, Ctx, HashWriter, PlayerIndex, SimObject, UpkeepSize, World } from '../contracts';
import { moduleKey, weaponsOf } from '../combat/slots';
import { hasStatus } from '../core/status';
import type { EconomyContributor } from '../player/economy';
import { persistClasses } from '../persist/registry';

/** The weapon-bonus condition a tier-2 brown-out sets on objects with `powerUpkeep` (a row of `gameData.weaponBonuses`). */
export const BROWNOUT_CONDITION = 'brownout';

class PowerUpkeep implements Component, EconomyContributor {
  readonly type = 'powerUpkeep';
  /** The draw is in the owner's demand (or supply). */
  private counted = false;
  /** The `brownout` weapon-bonus condition is set on the object. */
  private throttled = false;
  /** The owner's tier-2 brown-out applies (set by the economy's edges, `start` and `stop`); the condition is `want` unless a Herald's field shelters the object. */
  private want = false;
  /** A Herald's field covers the object (upkeep/heraldField.ts): it keeps full fire rate in a tier-2 brown-out. */
  private sheltered = false;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: PowerUpkeepConfig, private readonly world: World) {}

  private alive(): boolean {
    return !hasStatus(this.obj.status, 'underConstruction') && !hasStatus(this.obj.status, 'dying') && !hasStatus(this.obj.status, 'destroyed');
  }

  /** The current owner's faction runs upkeep: it has brown-out tiers (`FactionDef.brownoutTiers`, the flag the economy's tiers already read). */
  private ownerRunsUpkeep(): boolean {
    return this.world.content.factions.get(this.world.players[this.obj.owner]?.faction ?? '')?.brownoutTiers !== undefined;
  }

  /** A unit, not a structure: Lean Draw (docs/components/null-cards.md) halves only the units' draw. */
  private isUnit(): boolean {
    return !this.obj.template.kinds.includes('structure');
  }

  /** The size class the Null power ledger sorts this draw into: small = kind `infantry`, large = kind `largeFrame`, else none. */
  private size(): UpkeepSize | undefined {
    const kinds = this.obj.template.kinds;
    return kinds.includes('largeFrame') ? 'large' : kinds.includes('infantry') ? 'small' : undefined;
  }

  /** The counted unit draw and its size class, for the Null power ledger's seed (`rawUnitDraws`). */
  rawUnitDraw(): { draw: number; size: UpkeepSize | undefined } {
    return { draw: this.unitDraw(), size: this.size() };
  }

  /** The demand this object puts on its owner now and that Lean Draw halves: its draw while it is counted, positive and a unit's; else 0. */
  unitDraw(): number {
    return this.counted && this.cfg.draw > 0 && this.isUnit() ? this.cfg.draw : 0;
  }

  /** Puts the draw on the current owner and applies the owner's tier-2 slowdown. An owner whose faction does not run upkeep gets no draw and no slowdown. */
  private start(): void {
    if (this.counted || !this.alive() || !this.ownerRunsUpkeep()) return;
    this.counted = true;
    this.world.services.economy.upkeep(this.obj.owner, this.cfg.draw, true, this.isUnit(), this.size());
    this.setThrottled((this.world.players[this.obj.owner]?.brownoutTier ?? 0) >= 2);
  }

  /** Takes the draw off the owner it was put on (the object's current owner: the capture releases before the switch). */
  private stop(): void {
    if (!this.counted) return;
    this.counted = false;
    this.setThrottled(false);
    this.world.services.economy.upkeep(this.obj.owner, this.cfg.draw, false, this.isUnit(), this.size());
  }

  /** The economy's tier-2 edge, and `start`/`stop`. */
  setThrottled(on: boolean): void {
    this.want = on;
    this.apply();
  }

  /** A Herald's field now covers the object (or no longer does). */
  setSheltered(on: boolean): void {
    if (this.sheltered === on) return;
    this.sheltered = on;
    this.apply();
  }

  /** Whether a Herald's field covers the object now (read by tests and the silence rules). */
  get isSheltered(): boolean { return this.sheltered; }

  /** The condition follows the brown-out unless the object is sheltered. */
  private apply(): void {
    const on = this.want && !this.sheltered;
    if (this.throttled === on) return;
    this.throttled = on;
    weaponsOf(this.obj)?.setBonusCondition(BROWNOUT_CONDITION, on);
  }

  /** `Economy.objectEnergy(obj, true)`: the object was made complete, or finished construction. (Not `onCreate`: a checkpoint load runs that on every rebuilt object, and the saved player totals already hold the draw.) */
  joinEconomy(): void { this.start(); }
  onDie(_ctx: Ctx, _info: DeathInfo): void { this.stop(); }
  releaseEconomy(): void { this.stop(); }
  reacquireEconomy(): void { this.start(); }

  writeHash(h: HashWriter): void {
    h.bool(this.counted);
    h.bool(this.throttled);
    if (this.sheltered) h.bool(true); // only an object a Herald covers writes this, so a world without Heralds hashes as before
  }
}

/** The `powerUpkeep` component of an object, or undefined. */
export function upkeepOf(o: SimObject): { setThrottled(on: boolean): void; setSheltered(on: boolean): void; readonly isSheltered: boolean } | undefined {
  return o.components.find((c): c is PowerUpkeep => c.type === 'powerUpkeep') as PowerUpkeep | undefined;
}

/** The part of `owner`'s demand that its living units draw (Lean Draw's half is taken from it): the sum of the counted draws of its non-structure objects with `powerUpkeep`. */
export function unitDrawOf(world: World, owner: PlayerIndex): number {
  const ledger = world.players[owner]?.nullGrid;
  if (ledger !== undefined) return ledger.appliedDraw; // a player with factor upgrades: Lean Draw halves the scaled draw the ledger put into the demand
  let sum = 0;
  for (const o of world.objects()) {
    if (o.owner !== owner || hasStatus(o.status, 'destroyed')) continue;
    const c = o.components.find((x): x is PowerUpkeep => x.type === 'powerUpkeep');
    if (c !== undefined) sum += c.unitDraw();
  }
  return sum;
}

/** The raw (unscaled) counted unit draws of `owner` by size class: what the Null power ledger starts from when a factor upgrade is first owned. */
export function rawUnitDraws(world: World, owner: PlayerIndex): { small: number; large: number; other: number } {
  const sum = { small: 0, large: 0, other: 0 };
  for (const o of world.objects()) {
    if (o.owner !== owner || hasStatus(o.status, 'destroyed')) continue;
    const c = o.components.find((x): x is PowerUpkeep => x.type === 'powerUpkeep');
    if (c === undefined) continue;
    const { draw, size } = c.rawUnitDraw();
    sum[size ?? 'other'] += draw;
  }
  return sum;
}

/** Sets or clears the tier-2 slowdown on every living object of `owner` that carries `powerUpkeep`. */
export function throttleOwner(world: World, owner: PlayerIndex, on: boolean): void {
  for (const o of world.objects()) if (o.owner === owner && !hasStatus(o.status, 'destroyed')) upkeepOf(o)?.setThrottled(on);
}

export const powerUpkeepFactory: ComponentFactory = {
  type: 'powerUpkeep',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new PowerUpkeep(moduleKey(obj, ctx, 'powerUpkeep'), obj, config as PowerUpkeepConfig, ctx.world);
  },
};

export const upkeepFactories: readonly ComponentFactory[] = [powerUpkeepFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(PowerUpkeep);
