// Owner: 2050 Null Directive N4 (docs/plans/2050-generals-null-build.md, 1.6 and open question 3). Foreclosure, the Null capstone: `power.nullCard` effect `foreclosure` sets
// `PlayerState.foreclosureUntil` (upkeep/cards.ts), and the economy step calls `foreclosureStep` each tick. While the timer runs, once a second (when `until - tick` is a multiple of 30) every finished
// enemy structure that is unpowered loses `percentPerSecond` of its maximum health, ignoring armour (unresistable damage; it can kill). Unpowered = switched off by its owner's brown-out
// (disabled `underpowered`: any deficit for a one-tier faction, tier 3 for a tiered one) or its owner's power is cut now (a Blackout, a power hack, a sabotage). A launch while it runs keeps
// the later end. The share is read from the launching card's settings: the owner's own power-card object first, else the first template in the content that has one.

import type { PowerNullCardConfig } from '@threat-command/packs/sim';
import { disabledBit } from '@threat-command/packs/sim';
import type { PlayerIndex, PlayerState, SimObject, World } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { DAMAGE_UNRESISTABLE, makeDamageInfo } from '../combat/damage';
import { hasStatus } from '../core/status';
import { nullCardConfigOf } from './cards';

const UNDERPOWERED_BIT = 1 << disabledBit('underpowered');

/** The share of health per second Foreclosure takes for `owner`, or 0 when no power card of the kind is to be found. */
function percentFor(world: World, owner: PlayerIndex): number {
  for (const o of world.objects()) {
    if (o.owner !== owner || hasStatus(o.status, 'destroyed')) continue;
    const c = nullCardConfigOf(o);
    if (c !== undefined && c.effect === 'foreclosure') return c.percentPerSecond ?? 0;
  }
  for (const t of world.content.templates) {
    for (const c of t.components) {
      if (c.type !== 'power.nullCard') continue;
      const cfg = c.config as unknown as PowerNullCardConfig;
      if (cfg.effect === 'foreclosure') return cfg.percentPerSecond ?? 0;
    }
  }
  return 0;
}

/** Whether a structure is unpowered: switched off for want of power, or its owner's power is cut now. */
function unpowered(world: World, o: SimObject): boolean {
  if (((o.disabled[0] ?? 0) & UNDERPOWERED_BIT) !== 0) return true;
  const until = world.players[o.owner]?.powerSabotagedUntil ?? 0;
  return until !== 0 && world.tick < until;
}

/** One tick of the owner's Foreclosure: the sweep on a whole second, the end of the record. Called by the economy step for every player. */
export function foreclosureStep(world: World, s: PlayerState): void {
  const until = s.foreclosureUntil;
  if (until === undefined) return;
  const remaining = until - world.tick;
  if (remaining <= 0) {
    delete s.foreclosureUntil;
    return;
  }
  if (remaining % (TICKS_PER_SECOND) !== 0) return;
  const percent = percentFor(world, s.index);
  if (percent <= 0) return;
  for (const o of world.objects()) {
    if (!o.template.kinds.includes('structure') || hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction')) continue;
    if (world.relationship(s.index, o.owner) !== 'enemies') continue;
    const body = o.slots.body;
    if (body === undefined || body.health <= 0 || !unpowered(world, o)) continue;
    body.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: s.index, damageType: DAMAGE_UNRESISTABLE, deathType: 'normal', amount: body.maxHealth * percent / 100 }));
  }
}
