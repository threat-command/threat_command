// Powers from data (docs/plans/2050-ai-roster.md section 6, task R6; feature `powers`). The AI fires every special power it owns by what the power's MECHANIC does, never by name:
// the hand-written `powers` list of a build order is not read while this feature is on (the script action that list compiles to does nothing, see actions/index.ts).
//
//   infantry   Contagion (the use keeps its old name): at the enemy's richest crowd of machines (doctrine/contagion.ts)
//   damage     at the enemy's greatest worth: the existing worth search (`computeSuperweaponTarget`, the one `skirmishFireSpecialPowerAtMostCost` uses), fired when the spot is worth enough
//   own        a buff or repair on the AI's own units, where they gain most (`skirmishFireSpecialPowerAtOwn`: damaged vehicles, or units in a fight)
//   summon     drop pods, an ambush, a gunship, a sneak attack: at the centre of the fight the AI's units are in
//   recon      a scan, a drone, a satellite: at the enemy's greatest worth (ahead of a wave), or no target at all
//   mines      across the enemy's approach: a third of the way from the AI's base towards the enemy's greatest worth
//   plan       a battle plan: by posture (units fighting at home hold the line, units fighting away bombard, otherwise search and destroy)
//   heat       Kiln's Coolant Burst and Stoke: the spot with the most in-fight Kiln units that the power's heat rule wants (doctrine/heatPowers.ts)
//   passive    nothing to fire (a bounty is bought as a science and works at once)
//   decoy      a fake army (the Ghost Army) at the far side of the enemy base from the AI's own wave, while that wave is out attacking (`decoyPoint`)
//
// A power whose mechanic is not in `POWER_USE` is left to the abilities task (R5). The worth search draws once from `ai.rng` per search, searches run every `SEARCH_EVERY` passes, and
// everything else is integer or plain float arithmetic over lists in id order (docs/components/dmath.md). The only state is `Doctrine.battlePlan`, the plan last asked for.

import type { AiArg, BattlePlanKind, ObjectView, PowerSlot, SpecialPowerDef, Vec2 } from '../../contracts';
import { disabledBit, SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { fireAtOwn, markShot, planAtOwn } from '../powers';
import { heatSpot } from './heatPowers';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { computeSuperweaponTarget, playerStructureBounds } from '../superweapon';
import { contagionTarget, MIN_CONTAGION_WORTH } from './contagion';
import { rulesViewOf } from './rulesView';

export type PowerUse =
  | { readonly use: 'damage' }
  | { readonly use: 'infantry' }
  | { readonly use: 'own'; readonly mode: 'damaged' | 'fighting'; readonly kind?: string; readonly verdict?: boolean }
  | { readonly use: 'summon' }
  | { readonly use: 'recon' }
  | { readonly use: 'mines' }
  | { readonly use: 'plan' }
  | { readonly use: 'heat'; readonly mode: 'zero' | 'nearCap' }
  | { readonly use: 'passive' }
  | { readonly use: 'scrapRain' }
  | { readonly use: 'decoy' };

/** The special-power mechanics this feature fires, and how, by the neutral kind the 2050 rules write (the sim holds the engine's canonical name: `powerUseOf` converts). */
export const POWER_USE: Readonly<Record<string, PowerUse>> = {
  artilleryBarrage: { use: 'damage' },
  blightBomb: { use: 'damage' },
  carpetStrike: { use: 'damage' },
  empPulse: { use: 'damage' },
  contagion: { use: 'infantry' },
  orbitalLance: { use: 'damage' },
  blastMissileStrike: { use: 'damage' },
  a10ThunderboltStrike: { use: 'damage' },
  napalmStrike: { use: 'damage' },
  thermobaricDrop: { use: 'damage' },
  frenzy: { use: 'own', mode: 'fighting' },
  gpsScrambler: { use: 'own', mode: 'fighting' },
  repairVehicles: { use: 'own', mode: 'damaged', kind: 'vehicle' },
  scrapRepair: { use: 'own', mode: 'damaged', kind: 'vehicle', verdict: true },
  scrapRain: { use: 'scrapRain' },
  dropPods: { use: 'summon' },
  ambush: { use: 'summon' },
  gunshipOverwatch: { use: 'summon' },
  sneakAttack: { use: 'summon' },
  radarVanScan: { use: 'recon' },
  spyDrone: { use: 'recon' },
  spySatellite: { use: 'recon' },
  ciaIntelligence: { use: 'recon' },
  clusterMines: { use: 'mines' },
  changeBattlePlans: { use: 'plan' },
  coolantBurst: { use: 'heat', mode: 'zero' },
  stoke: { use: 'heat', mode: 'nearCap' },
  cashBounty: { use: 'passive' },
  ghostArmy: { use: 'decoy' },
};

/**
 * The spot a decoy is fired at (FI-7 R2): `DECOY_OFFSET` beyond the middle of the enemy's structures, on the side opposite the AI's wave. The wave is the AI's units that are out attacking
 * (an attack-move, an attack on an object or a position), when there are at least `MIN_ENGAGED` of them. Null when there is no such wave, no enemy structure, or the wave is on the base's centre.
 */
export function decoyPoint(ai: AiPlayer, enemy: number): Vec2 | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const u of ai.tv.mine) {
    if (!isAlive(u) || isUnderConstruction(u) || !isUnit(u) || u.containedBy !== null) continue;
    const goal = u.slots.ai?.goal();
    if (goal === undefined || (goal.kind !== 'attackMove' && goal.kind !== 'attackObject' && goal.kind !== 'attackPosition')) continue;
    n++;
    sx += u.pos.x;
    sy += u.pos.y;
  }
  if (n < MIN_ENGAGED) return null;
  const b = playerStructureBounds(ai, enemy);
  if (b.loX === 0 && b.loY === 0 && b.hiX === 0 && b.hiY === 0) return null;
  const base = { x: (b.loX + b.hiX) / 2, y: (b.loY + b.hiY) / 2 };
  const wave = { x: sx / n, y: sy / n };
  const dx = base.x - wave.x;
  const dy = base.y - wave.y;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len === 0) return null;
  return { x: base.x + (dx / len) * DECOY_OFFSET, y: base.y + (dy / len) * DECOY_OFFSET };
}

/** How the doctrine uses a power, from its mechanic, or undefined for a mechanic it has no rule for. */
export function powerUseOf(def: SpecialPowerDef | undefined): PowerUse | undefined {
  if (def === undefined) return undefined;
  const kind = Object.hasOwn(SPECIAL_POWER_NEUTRAL, def.power) ? SPECIAL_POWER_NEUTRAL[def.power]! : def.power;
  return Object.hasOwn(POWER_USE, kind) ? POWER_USE[kind] : undefined;
}

/** A decoy lands this far beyond the enemy base, on the side away from the AI's wave (FI-7 R2, the Ghost Army). */
export const DECOY_OFFSET = 600;

/** A damage power is fired only at a spot worth at least this much of the enemy's build cost (a few structures, not a lone truck). */
export const MIN_DAMAGE_WORTH = 1000;
/** A buff is fired only where the units in it are worth at least this much (lost health for a repair, the build cost of those in a fight for a field). */
export const MIN_OWN_WORTH = { damaged: 200, fighting: 600 } as const;
/** Units in a fight before a summon goes to it or a battle plan treats it as one. */
export const MIN_ENGAGED = 3;
/** A fight this close to the AI's own structures is a defence (squared in use). */
const HOME_RADIUS = 900;
/** The searches (a worth search scans the enemy's base) run on every this many doctrine passes. */
export const SEARCH_EVERY = 4;

const DISABLED_ANY = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0 || ((o.disabled[0] ?? 0) & (1 << disabledBit('unmanned'))) !== 0;
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const radiusOf = (def: SpecialPowerDef): number => (def.radiusCursorRadius > 50 ? def.radiusCursorRadius : 50);

/** The AI's finished, enabled object holding a ready module of the power, with the module, or undefined (also when the required science is not owned). */
function readyModule(ai: AiPlayer, def: SpecialPowerDef): { slot: PowerSlot; object: ObjectView } | undefined {
  if (def.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(def.requiredScience) !== true) return undefined;
  for (const slot of ai.w.powers.modulesOf(ai.player, def.id)) {
    const object = ai.tv.mineById.get(slot.object.id);
    if (object === undefined || !slot.isReady() || isUnderConstruction(object) || DISABLED_ANY(object)) continue;
    return { slot, object };
  }
  return undefined;
}

export interface Fight { readonly units: number; readonly at: Vec2 | null }
/** The AI's units in an engagement (an attack, attack-move, guard or hunt that has a victim), and the middle of what they are fighting. */
function fightOf(ai: AiPlayer): Fight {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const u of ai.tv.mine) {
    if (!isAlive(u) || isUnderConstruction(u) || !isUnit(u) || u.containedBy !== null) continue;
    const brain = u.slots.ai;
    const victim = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
    if (victim === null) continue;
    const pos = victim.kind === 'object' ? ai.w.get(victim.id)?.pos : victim.pos;
    if (pos === undefined) continue;
    n++;
    sx += pos.x;
    sy += pos.y;
  }
  return { units: n, at: n === 0 ? null : { x: sx / n, y: sy / n } };
}

/** The middle of the AI's own structures, or null with none. */
function homeOf(ai: AiPlayer): Vec2 | null {
  let n = 0;
  let sx = 0;
  let sy = 0;
  for (const o of ai.tv.mine) {
    if (!isStructure(o) || isUnderConstruction(o)) continue;
    n++;
    sx += o.pos.x;
    sy += o.pos.y;
  }
  return n === 0 ? null : { x: sx / n, y: sy / n };
}

/** The battle plan the AI's posture asks for. */
export function postureOf(fight: Fight, home: Vec2 | null): BattlePlanKind {
  if (fight.units < MIN_ENGAGED || fight.at === null) return 'searchAndDestroy';
  return home !== null && dist2(fight.at, home) <= HOME_RADIUS * HOME_RADIUS ? 'holdTheLine' : 'bombardment';
}

export const PLAN_INDEX: Readonly<Record<BattlePlanKind, number>> = { bombardment: 1, holdTheLine: 2, searchAndDestroy: 3 };
const PLAN_OF_OPTION: readonly (readonly [string, BattlePlanKind])[] = [['optionOne', 'bombardment'], ['optionTwo', 'holdTheLine'], ['optionThree', 'searchAndDestroy']];

/**
 * One pass of the feature. `pass` counts doctrine passes (the cadence of the searches), `lastPlan` is the battle plan last asked for (0 none); returns the new `lastPlan`.
 */
export function firePowers(ai: AiPlayer, pass: number, lastPlan: number): number {
  const me = ai.w.players[ai.player];
  const enemy = ai.enemy.current();
  if (me === undefined) return lastPlan;
  const ready = new Set<string>();
  for (const v of ai.w.powers.viewOf(ai.player)) if (v.percent >= 100 && !v.paused && !v.unpowered) ready.add(v.power);
  if (ready.size === 0) return lastPlan;
  const view = rulesViewOf(ai.w.content);
  const search = pass % SEARCH_EVERY === 0;
  let plan = lastPlan;
  let fight: Fight | undefined;
  let home: Vec2 | null | undefined;
  const fightNow = (): Fight => (fight ??= fightOf(ai));
  const homeNow = (): Vec2 | null => (home === undefined ? (home = homeOf(ai)) : home);

  for (const id of [...ready].sort()) {
    const def = ai.w.content.specialPowers.get(id);
    const rule = powerUseOf(def);
    if (def === undefined || rule === undefined || rule.use === 'passive' || rule.use === 'scrapRain') continue; // a bounty works at once; the rain has its own pass (scrapRain.ts)
    const host = readyModule(ai, def);
    if (host === undefined) continue;
    const buttons = view.buttons.get(def.id) ?? [];
    const needsPos = buttons.some((b) => b.options.includes('needTargetPos'));
    const construct = buttons.some((b) => b.action.startsWith('specialPowerConstruct'));
    const send = (pos?: Vec2): void => {
      const at = pos === undefined ? {} : { pos: { x: pos.x, y: pos.y } };
      ai.issue(construct && pos !== undefined
        ? { type: 'specialPowerConstruct', player: ai.player, objects: [host.object.id], power: def.id, pos: { x: pos.x, y: pos.y }, yaw: ai.base.turnYaw(0) }
        : { type: 'specialPower', player: ai.player, objects: [host.object.id], power: def.id, ...at });
    };

    switch (rule.use) {
      case 'damage': {
        if (!search || enemy === null) break;
        const t = computeSuperweaponTarget(ai, def, enemy, radiusOf(def));
        if (t.found && t.value >= MIN_DAMAGE_WORTH && t.pos.x * t.pos.x + t.pos.y * t.pos.y > 0) send(t.pos);
        break;
      }
      case 'infantry': {
        // Contagion (FI-7 S3, doctrine/contagion.ts): the best crowd of the enemy's machines, worth enough, at a spot the sim accepts
        if (!search || enemy === null) break;
        const t = contagionTarget(ai, enemy, radiusOf(def));
        if (t !== null && t.value >= MIN_CONTAGION_WORTH && ai.w.queries.powerTargetVerdict(ai.player, host.object, def.id, t.pos) === null) send(t.pos);
        break;
      }
      case 'own': {
        const args: AiArg[] = [def.id, rule.mode, ...(rule.kind === undefined ? [] : [rule.kind]), MIN_OWN_WORTH[rule.mode]];
        if (rule.verdict === true) {
          // a power the sim can refuse for a cost (Bolt-on: scrap): the order is made only when the sim's verdict accepts the spot
          const shot = planAtOwn(ai, args);
          if (shot !== null && shot.command.type === 'specialPower' && shot.command.pos !== undefined && ai.w.queries.powerTargetVerdict(ai.player, shot.source, def.id, shot.command.pos) === null) {
            ai.issue(shot.command);
            markShot(ai, shot);
          }
          break;
        }
        fireAtOwn(ai, args);
        break;
      }
      case 'summon': {
        const f = fightNow();
        if (f.units >= MIN_ENGAGED && f.at !== null) send(f.at);
        break;
      }
      case 'recon': {
        if (!search || enemy === null) break;
        if (!needsPos) { send(); break; }
        const t = computeSuperweaponTarget(ai, def, enemy, radiusOf(def));
        if (t.found && t.pos.x * t.pos.x + t.pos.y * t.pos.y > 0) send(t.pos);
        break;
      }
      case 'mines': {
        const h = homeNow();
        if (!search || enemy === null || h === null) break;
        const t = computeSuperweaponTarget(ai, def, enemy, radiusOf(def));
        if (t.found && t.value > 0) send({ x: h.x + (t.pos.x - h.x) / 3, y: h.y + (t.pos.y - h.y) / 3 });
        break;
      }
      case 'heat': {
        const at = heatSpot(ai, rule.mode, radiusOf(def));
        if (at !== null) send(at);
        break;
      }
      case 'decoy': {
        const at = enemy === null ? null : decoyPoint(ai, enemy);
        if (at !== null) send(at);
        break;
      }
      case 'plan': {
        const want = postureOf(fightNow(), homeNow());
        if (PLAN_INDEX[want] === plan) break;
        const option = PLAN_OF_OPTION.find(([, p]) => p === want)?.[0];
        if (option === undefined || !buttons.some((b) => b.options.includes(option))) break;
        ai.issue({ type: 'battlePlan', player: ai.player, objects: [host.object.id], plan: want });
        plan = PLAN_INDEX[want];
        break;
      }
    }
  }
  return plan;
}
