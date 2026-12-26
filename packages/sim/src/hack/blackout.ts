// Owner: Null Directive completion WP7 (docs/components/blackout.md). `power.blackout`: the superweapon of the Null Directive's Blackout structure. Engine extension with no Zero Hour
// counterpart: the sim registers the factory only for content that configures the type (parts/u2050.ts), so every other world keeps its hash.
//
//   launch  = no target. Every enemy of the owner (`world.relationship` 'enemies'; never the owner, an ally or a neutral) loses its power for `seconds`:
//               - the economy's power sabotage (supply ratio 0, brown-out, radar dark, `powered` objects offline; a tiered faction goes to tier 3), and
//               - every finished, standing enemy object in `categories` (defences, production, radar: the hack's categories) is disabled `hacked` for the same time whether or not it
//                 needs power, so the Blackout does the same to Kiln's unpowered turrets and to Fray, which has no grid. Objects built during it are not switched off.
//   length  = `seconds` x 30 ticks, from the launch tick T: the enemy is off on ticks T .. T+length-1 and back on tick T+length, the tick `blackoutEnded` is emitted. (The sabotage is given
//             the end `T+length-1`: EA's brown-out flags clear the tick after the sabotage tick, so this makes the brown-out, the radar and the `underpowered` bit end on the same tick as
//             the object disables.)
//   twice   = a second launch while it runs extends to the later end, it does not stack (the disables and the sabotage both keep the later end; each victim's one ledger record moves).
//   events  = `blackoutStarted { by, victims, durationTicks }` at the launch, `blackoutEnded { target, by }` for each victim when its power returns (combat/hackLedger.ts: the record
//             outlives the launching structure, so the end is told even if it falls). Both go to every player (ui/events.ts). The cooldown is the special-power kernel's.
//   not a hack = the targets' firewalls do not shorten it.

import type { ComponentFactory, PlayerIndex, PowerSlot, PowerSource, PowerTarget, SimObject } from '../contracts';
import { TICKS_PER_SECOND } from '../contracts';
import { disableUntil } from '../combat/timedDisable';
import { hacksOf } from '../combat/hackLedger';
import { moduleKey } from '../combat/slots';
import { playerFactorNamed } from '../player/factors';
import { powerComponent } from '../power/modules';
import type { HackCategoryRuntime } from './index';
import { hackTargets } from './index';

export interface BlackoutRuntime {
  specialPower: string | null;
  startsPaused: boolean;
  scriptedSpecialPowerOnly: boolean;
  /** How long the enemy's power is off, in seconds. */
  seconds: number;
  /** What is switched off besides the grid, whatever its power. */
  categories: readonly HackCategoryRuntime[];
}

const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** The settings of an object's Blackout module, or undefined. */
export function blackoutConfigOf(o: SimObject): BlackoutRuntime | undefined {
  for (const c of o.components) if (c.type === 'power.blackout') return (c as unknown as { config(): BlackoutRuntime }).config();
  return undefined;
}

const blackoutFactory: ComponentFactory = {
  type: 'power.blackout',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx) {
    const cfg = config as unknown as BlackoutRuntime;
    const world = ctx.world;
    const comp = powerComponent('power.blackout', obj, world, moduleKey(obj, ctx, 'power.blackout'), { ...cfg, locked: false }, false, (_slot: () => PowerSlot, _target: PowerTarget, _source: PowerSource) => {
      if (isDisabled(obj)) return false;
      const victims: PlayerIndex[] = [];
      for (const p of world.players) if (p.index !== obj.owner && world.relationship(obj.owner, p.index) === 'enemies') victims.push(p.index);
      // `blackout.duration` (Grid 1.5: 10 s becomes 15 s): the launcher's factor, read only when an owned upgrade names it, so a launch without one is as before
      const stretch = playerFactorNamed(world, obj.owner, 'blackout.duration');
      const length = Math.max(1, Math.round((stretch === undefined ? cfg.seconds : cfg.seconds * stretch) * TICKS_PER_SECOND));
      const until = world.tick + length;
      for (const victim of victims) {
        world.services.economy.sabotagePower(victim, until - 1);
        for (const cat of cfg.categories) for (const o of hackTargets(world, victim, cat)) disableUntil(world, o, 'hacked', until);
        hacksOf(world)?.addBlackout(until, victim, obj.owner, world.tick);
      }
      world.emit({ type: 'blackoutStarted', by: obj.owner, victims, durationTicks: length });
      return true;
    });
    return Object.assign(comp, { config: () => cfg });
  },
};

export const blackoutFactories: readonly ComponentFactory[] = [blackoutFactory];
