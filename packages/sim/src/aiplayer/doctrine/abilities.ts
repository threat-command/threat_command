// The unit-ability registry of the 2050 AI (docs/plans/2050-ai-roster.md section 5, task R5). Every special power a unit or building hosts is fired when the rule for its
// MECHANIC (the power's `power` kind, or the component a unit carries) finds a fitting target in reach. The unit that fired goes back to its team's current order once it is
// free: the team's last order is remembered as the team gives it (`noteOrder`, called from `AiPlayer.issue`), and re-given to the unit alone (`rejoin`). Rules name no unit.
//
// Only with the `abilities` feature on. Off, nothing here runs and nothing is hashed; the scripts' jet pack, hack and Blackout actions do nothing then (`actions/index.ts`), so
// the doctrine is the one that fires them. The rules that exist in the plan engine already (`powers.ts` plan* functions) are called, not copied.
//
// Determinism: reads only the world and the controller's own state; sources are checked in id order, spread over ticks by id (each source every `SCAN_TICKS` ticks at its own
// offset); no random draw; integer and squared-distance arithmetic only. Saved with the doctrine (persistClasses).

import type { Command, EnterCollideKind, HashWriter, ObjectId, ObjectView, SpecialPowerDef, TemplateDef, Vec2 } from '../../contracts';
import { ENTER_COLLIDE_ACTIONS, ENTER_COLLIDE_KINDS } from '../../contracts';
import { disabledBit, SPECIAL_POWER_NEUTRAL } from '@threat-command/packs/sim';
import { inFrontArc } from '../../combat/coverShield';
import { captureAllowed } from '../../specialAbility/captureTarget';
import { cos, PI } from '../../math/dmath';
import { persistClasses } from '../../persist/registry';
import { hasStatus } from '../../core/status';
import type { BitWords } from '../../contracts';
import { isAlive, isCommandCenterTemplate, isHarvesterTemplate, isPowerTemplate, isStructure, isUnderConstruction, isUnit, silenceBlocksPower } from '../objects';
import type { AiPlayer } from '../player';
import type { TeamInstance } from '../state';
import { firedThisTick, markShot, planBlackout, planHack, planJetPack, shootsGround } from '../powers';
import type { Shot } from '../powers';
import { PASS_CLASSES } from './passes';
import { deepBoreOrder } from './deepBore';
import { harpoonOrder } from './harpoon';
import { highDraw } from './highDraw';
import { pounce } from './pounce';
import { flakMode } from './flakMode';
import { flashoverOrder, grappleOrder, yankOrder } from './vesper';
import { auditOrder } from './audit';
import { silenceOrder } from './hush';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { armedNear, boundingRadius, closeTo, detectorsNear, ENEMY_HACKER_NEAR_BASE, FLUSH_HOLD_TICKS, FLUSH_MAX_TICKS, flushPointOf, gunsNear, inside, isDetected, LIMITS, MISSION_TICKS, pictureOf, planRoute, PLAN_TICKS, CHECK_TICKS, TARGET_COOLDOWN_TICKS, ARRIVE_RANGE, DASH_RANGE, HOME_ARRIVE_RANGE } from './taps';
import type { Disc, FlushMission, Mission, Picture, Route } from './taps';
import { capturersNeeded, CREW_RADIUS, isObjectiveGun, objectiveGuns } from './objectives';
import { perceives } from './threat';
import { polygonNamed, shieldHides } from '../world';
import type { ThermalPurgeConfig, WreckTowConfig } from '@threat-command/packs/sim';
import { boundingCircleRadius } from '../../spatial/geometry';
import { along, edgeAfter, halfAcross, slotOf, TOW_ARRIVE, TOW_BACK, TOW_FETCH_TICKS, TOW_GATE, TOW_HQ_OFFSET, TOW_MAX_TICKS, TOW_MIN_LIFE_TICKS, TOW_SPOT_ARRIVE, TOW_STEP, TOW_TRIES, TOW_WRECK_RANGE, wingFor, wingOpenOn } from './tow';
import type { TowMission, WallLine } from './tow';

/** A source is checked once in this many ticks (its own offset is its id), so the scans spread over the interval. */
export const SCAN_TICKS = 15;
/** A free hacker farther than this from every structure of its own is called back (recallStray); the balance harness calls a unit outside its base at 500. */
const STRAY_RADIUS = 400;
/** Reach of a unit's target search (world units). */
const REACH = 350;
const CHARGE_REACH = 300;
const DISGUISE_REACH = 900;
/** A defence a unit may take a disable on: the enemy value must be at least this much (credits). */
const VALUABLE = 500;
/** A spot is worth a drop when the enemy value inside its radius is at least this much (credits). */
const PACKED = 400;
/** A capture target with an enemy gun this close is defended and left alone. */
const DEFENDED = 250;
/** Enemy units this close to a vehicle escort it. */
const ESCORT = 250;
/** A power order not seen to fire within this many ticks was refused: the source is asked again after `RETRY_TICKS`. */
const REFUSED_TICKS = 30;
/** A refused source is asked again after 150 ticks, then 300, 600 ... up to `RETRY_MAX_TICKS`; one order of it accepted starts the count again (`refuse`). */
const RETRY_TICKS = 150;
const RETRY_MAX_TICKS = 3600;
/** The commands a doctrine rule gives a source: a refusal of one of these for a source of the AI's player backs that source off. */
const DOCTRINE_COMMANDS: ReadonlySet<string> = new Set(['specialPower', 'commandButtonHunt', 'enterAndCollide', 'towWreck', 'releaseWreck', 'fireWeapon', 'enter']);
/** A unit that has not come free after this long goes back to its order regardless (30 s). */
const REJOIN_TICKS = 900;
/** The jet pack's defence limit, the same as the plan's default (`skirmishFireJetPack`). */
const JET_MAX_DEFENCE = 400;
const BLACKOUT_MIN_ENGAGED = 3;
const BLACKOUT_REACH = 350;
/** Hackers that must be inside a hacking building before its hack is launched (the hack lasts a second for each). */
const HACK_MIN_HACKERS = 3;
/** Overcharge is switched on for a plant at least this healthy. */
const OVERCHARGE_MIN_HEALTH = 0.6;
/** Most orders the global plans give in one pass. */
const MAX_SHOTS = 8;

/** The orders a team gives to its members: remembered as the team's current order. `stop` clears it. */
const ORDER_TYPES: ReadonlySet<string> = new Set(['move', 'attackMove', 'attackArea', 'guardArea', 'hunt', 'followPath', 'attackObject', 'enter']);

/** A unit that fired and goes back to its team's order: `fired` once its power is no longer ready (or at once for a power-less order). */
export interface Pending {
  readonly key: string;
  readonly since: number;
  fired: boolean;
  readonly power: string | null;
}

/** What the rules read this tick: the enemy's live objects, and the objects a neutral or enemy capture could take. Sorted by id. */
export interface Env {
  readonly foes: readonly ObjectView[];
  readonly hostile: readonly ObjectView[];
  readonly guns: readonly ObjectView[];
}
/** `free` (optional): whether another unit of the player may be given an order now; a rule that sends several units at once (the capture of a structure that shoots) asks it. */
export type UnitRule = (env: Env, ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, free?: (o: ObjectView) => boolean) => Command | null;
type GlobalPlan = (ai: AiPlayer, power: string) => Shot | null;

const cmp = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const near = (a: Vec2, b: Vec2, r: number): boolean => dist2(a, b) <= r * r;
const hasComponent = (o: ObjectView, type: string): boolean => o.template.components.some((c) => c.type === type);
const isInfantry = (o: ObjectView): boolean => o.template.kinds.includes('infantry');
const isVehicle = (o: ObjectView): boolean => isUnit(o) && o.template.kinds.includes('vehicle');
const isDisabled = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;
const costOf = (ai: AiPlayer, o: ObjectView): number => ai.w.queries.calcCostToBuild(o.owner, o.template);

function isFoe(ai: AiPlayer, o: ObjectView): boolean {
  return o.owner !== ai.player && o.owner !== 0 && ai.w.relationship(ai.player, o.owner) === 'enemies';
}

/** The object the unit is fighting, or null: its engagement's victim (a hunt's included), as the AI reads it. */
function victimOf(ai: AiPlayer, src: ObjectView): ObjectView | null {
  const brain = src.slots.ai;
  const t = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
  if (t === null || t.kind !== 'object') return null;
  return ai.w.get(t.id) ?? null;
}
const engaged = (ai: AiPlayer, src: ObjectView): boolean => {
  const brain = src.slots.ai;
  const t = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
  return t !== null && t !== undefined;
};

/** The nearest object of `list` within `reach` of `from` that passes `ok`; ties go to the lower id (`list` is in id order). */
function nearest(list: readonly ObjectView[], from: ObjectView, reach: number, ok: (o: ObjectView) => boolean): ObjectView | null {
  let best: ObjectView | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const o of list) {
    if (!ok(o)) continue;
    const d = dist2(o.pos, from.pos);
    if (d > reach * reach) continue;
    if (d < bestD) { best = o; bestD = d; }
  }
  return best;
}

/** The most valuable enemy object within `REACH` that passes `ok`, at least `VALUABLE` credits; ties go to the lower id. */
function mostValuable(ai: AiPlayer, env: Env, from: ObjectView, ok: (o: ObjectView) => boolean): ObjectView | null {
  let best: ObjectView | null = null;
  let bestCost = VALUABLE - 1;
  for (const o of env.foes) {
    if (!ok(o) || !near(o.pos, from.pos, REACH)) continue;
    const c = costOf(ai, o);
    if (c > bestCost) { best = o; bestCost = c; }
  }
  return best;
}

/** Whether the power's own button (the verdict `specialPower` gives an order of this player) takes `o` as its target: a rule offers only what the sim would accept. */
const fits = (ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, o: ObjectView): boolean => !shieldHides(ai, o) && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, o) === null;

const powerOrder = (ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, target: { target: ObjectView } | { pos: Vec2; to?: Vec2 } | null): Command => {
  const base = { type: 'specialPower' as const, player: ai.player, objects: [src.id], power: def.id };
  if (target === null) return base;
  if ('target' in target) return { ...base, target: target.target.id };
  return { ...base, pos: { x: target.pos.x, y: target.pos.y }, ...(target.to === undefined ? {} : { to: { x: target.to.x, y: target.to.y } }) };
};
const atObject = (ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, o: ObjectView): Command => powerOrder(ai, src, def, { target: o });

/** A foe's gun within `DEFENDED` of the object, not the object itself: the object is defended. */
const defended = (env: Env, o: ObjectView): boolean => env.guns.some((g) => g.id !== o.id && near(g.pos, o.pos, DEFENDED));
/** A foe unit within `ESCORT` of the vehicle: the vehicle is escorted. */
const escorted = (env: Env, o: ObjectView): boolean => env.foes.some((e) => e.id !== o.id && isUnit(e) && near(e.pos, o.pos, ESCORT));

/** Whether the object is itself one of the foe's guns (the structures that fire by themselves). */
const isGun = (env: Env, o: ObjectView): boolean => env.guns.some((g) => g.id === o.id);

/**
 * The other capturers sent with `src` at `o`, a structure that shoots (an objective structure; any other gun of the foe is left alone as before): none when it will not shoot `src` long enough to
 * matter, the nearest ready, free ones of the same power within `CREW_RADIUS` otherwise; null when there are not enough of them (`capturersNeeded`, from the rules: the shots it fires against
 * their health), when its shot has a blast (a group dies together to it), or when it is not an objective structure.
 */
function captureCrew(env: Env, ai: AiPlayer, src: ObjectView, def: SpecialPowerDef, o: ObjectView, free: ((u: ObjectView) => boolean) | undefined): ObjectView[] | null {
  if (!isObjectiveGun(ai, o)) return null;
  const needed = capturersNeeded(ai, src, o);
  if (needed <= 1) return [];
  if (!Number.isFinite(needed) || free === undefined) return null;
  const mates: ObjectView[] = [];
  for (const slot of ai.w.powers.modulesOf(ai.player, def.id)) {
    const u = slot.object;
    if (u.id === src.id || !slot.isReady() || !isUnit(u) || !near(u.pos, src.pos, CREW_RADIUS) || !free(u) || engaged(ai, u) || !fits(ai, u, def, o)) continue;
    mates.push(u);
  }
  mates.sort((a, b) => dist2(a.pos, src.pos) - dist2(b.pos, src.pos) || a.id - b.id);
  return mates.length + 1 >= needed ? mates.slice(0, needed - 1) : null;
}

// ---- the rules, one per mechanic (keyed by the power's `power` kind) --------------------------------------------------------------------------------------------

/**
 * `infantryCaptureBuilding`, `stealthCaptureBuilding`: an undefended structure in reach that Zero Hour's AI would capture (`captureAllowed`, EA `canCaptureBuilding`): an enemy's, or a neutral one
 * that is `capturable` or (2050 has no such tag) a building. A tree, car wreck, rock or supply dock is neutral and not capturable, so it is never picked.
 */
const capture: UnitRule = (env, ai, src, def, free) => {
  const t = nearest(env.hostile, src, REACH, (o) => captureAllowed(ai.player, ai.w.relationship(ai.player, o.owner), o, (o.slots.garrison?.count() ?? 0) > 0, true) && !defended(env, o) && fits(ai, src, def, o) && (!isGun(env, o) || captureCrew(env, ai, src, def, o, free) !== null));
  if (t === null) return null;
  const crew = isGun(env, t) ? captureCrew(env, ai, src, def, t, free) : null;
  return crew === null || crew.length === 0 ? atObject(ai, src, def, t) : { type: 'specialPower', player: ai.player, objects: [src.id, ...crew.map((u) => u.id)], power: def.id, target: t.id };
};

/** `remoteDisableVehicle`: a valuable enemy vehicle, while the unit is in the fight. */
const disableVehicle: UnitRule = (env, ai, src, def) => {
  if (!engaged(ai, src)) return null;
  const t = mostValuable(ai, env, src, (o) => isVehicle(o) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** `hackerDisableBuilding`: a valuable enemy defence, while the unit is in the fight. */
const disableBuilding: UnitRule = (env, ai, src, def) => {
  if (!engaged(ai, src)) return null;
  const t = mostValuable(ai, env, src, (o) => isStructure(o) && o.template.kinds.includes('canAttack') && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** `remoteStealCash`: an enemy supply centre or headquarters in reach. */
const stealCash: UnitRule = (env, ai, src, def) => {
  const t = nearest(env.foes, src, REACH, (o) => isStructure(o) && (o.template.kinds.includes('fsSupplyCenter') || o.template.kinds.includes('commandCenter')) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** `missileDefenderLaserGuidedMissiles`: the unit's victim, when that is an enemy vehicle in reach. */
const paint: UnitRule = (env, ai, src, def) => {
  const v = victimOf(ai, src);
  if (v === null || !isFoe(ai, v) || !isVehicle(v) || !near(v.pos, src.pos, REACH) || !fits(ai, src, def, v)) return null;
  return atObject(ai, src, def, v);
};

/** `timedCharges`, `remoteCharges`, `boobyTrap`: the nearest enemy structure in reach (a remote charge goes off once the unit is clear: the engine's). */
const charge: UnitRule = (env, ai, src, def) => {
  const t = nearest(env.foes, src, CHARGE_REACH, (o) => isStructure(o) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** A vehicle must cost at least this much (credits) to be worth a Thermite Charge: the heavies and super-heavies, which the Breaker's rockets take far too long to kill. */
export const THERMITE_VALUE = 1000;
/** How long a Breaker sent to plant a charge is left alone: its run of up to `REACH` (350) at about 1.1 a tick, the unpack, and a margin. */
export const THERMITE_HOLD_TICKS = 450;

/** `tankHunterTntAttack` (the Breaker's Thermite Charge): the most costly enemy ground vehicle in reach worth at least `THERMITE_VALUE` that the verdict takes; the Breaker runs up and plants it. */
const thermite: UnitRule = (env, ai, src, def) => {
  const t = mostValuable(ai, env, src, (o) => isVehicle(o) && o.layer !== 'air' && costOf(ai, o) >= THERMITE_VALUE && perceives(o) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** `thermiteDrop`: a spot in reach where the enemy value inside the power's radius is greatest, at least `PACKED`. */
const area: UnitRule = (env, ai, src, def) => {
  const radius = Math.max(def.radiusCursorRadius, 50);
  let best: ObjectView | null = null;
  let bestSum = PACKED - 1;
  for (const e of env.foes) {
    if (!near(e.pos, src.pos, REACH)) continue;
    let sum = 0;
    for (const o of env.foes) if (near(o.pos, e.pos, radius)) sum += costOf(ai, o);
    if (sum > bestSum) { best = e; bestSum = sum; }
  }
  return best === null ? null : powerOrder(ai, src, def, { pos: best.pos });
};

/**
 * `disguiseAsVehicle`: while the unit moves (is not idle) and is not fighting, it copies the nearest enemy ground vehicle in reach. The engine takes only a ground vehicle as the
 * copy (not an aircraft, a boat or a cliff jumper: specialAbility), so a targetless order is refused.
 */
const disguise: UnitRule = (env, ai, src, def) => {
  const brain = src.slots.ai;
  if (brain === undefined || brain.isIdle() || engaged(ai, src)) return null;
  const t = nearest(env.foes, src, DISGUISE_REACH, (o) => isVehicle(o) && !['aircraft', 'boat', 'cliffJumper'].some((k) => o.template.kinds.includes(k)) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** `feedHijack`: an enemy vehicle in reach with no escort. */
const feedHijack: UnitRule = (env, ai, src, def) => {
  const t = nearest(env.foes, src, REACH, (o) => isVehicle(o) && !escorted(env, o) && fits(ai, src, def, o));
  return t === null ? null : atObject(ai, src, def, t);
};

/** The Sensor stake (`sensorStake`): the Dart's wave is engaged, at least `STAKE_UNITS` own weapon units stand within `STAKE_RADIUS` of it (the Dart counts), and none of them has the Mesh range: no joined node covers them. Dropped at the Dart's feet. */
const STAKE_UNITS = 3;
const STAKE_RADIUS = 250;
const sensorStake: UnitRule = (_env, ai, src, def) => {
  let armed = 0;
  let fighting = false;
  for (const o of ai.tv.mine) {
    if (!isUnit(o) || !isAlive(o) || o.template.weaponSets === undefined || o.template.weaponSets.length === 0 || !near(o.pos, src.pos, STAKE_RADIUS)) continue;
    const w = o.slots.weapons as { bonusConditions?: () => readonly string[] } | undefined;
    if (w?.bonusConditions?.().includes('mesh') === true) return null; // a node already covers one of them
    armed++;
    if (engaged(ai, o)) fighting = true;
  }
  return armed >= STAKE_UNITS && fighting ? powerOrder(ai, src, def, { pos: src.pos }) : null;
};

/**
 * The Warden's Brace (`brace`, a toggle): the unit is not walking anywhere (its order is not a move and it is not moving), is not braced, and at least `BRACE_FOES` enemy ground units
 * (infantry or vehicles, perceived) stand within `BRACE_REACH` of it inside its front 120 degrees. A braced unit stands up by itself when its team moves it (combat/brace.ts), so the rule
 * only decides when to kneel. The unit is not sent back to its team after it fires (`NO_REJOIN`): the team's next order is what stands it up.
 */
const BRACE_REACH = 300;
const BRACE_FOES = 1;
const COS_HALF_FRONT = cos(60 * (PI / 180));
const brace: UnitRule = (env, ai, src, def) => {
  const b = src.components.find((c) => c.type === 'brace') as unknown as { braced(): boolean; standing(): boolean } | undefined;
  const brain = src.slots.ai;
  if (b === undefined || b.braced() || b.standing() || brain === undefined || src.containedBy !== null) return null; // a press is refused while it stands up or rides in something
  const goal = brain.goal().kind;
  if (goal === 'move' || goal === 'attackMove' || goal === 'guardPosition' || goal === 'guardObject') return null; // the team is going somewhere
  const loco = src.slots.locomotion?.state();
  if (loco === 'moving' || loco === 'waitingForPath') return null;
  let foes = 0;
  for (const o of env.foes) {
    if (!isUnit(o) || o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget') || !perceives(o)) continue;
    const vx = o.pos.x - src.pos.x;
    const vy = o.pos.y - src.pos.y;
    const d2 = vx * vx + vy * vy;
    if (d2 > BRACE_REACH * BRACE_REACH || !inFrontArc(src, vx, vy, d2, COS_HALF_FRONT)) continue;
    foes++;
  }
  return foes >= BRACE_FOES ? powerOrder(ai, src, def, null) : null;
};

/**
 * The Lancer's Overwatch (`overwatch`, a toggle). On when the unit is not under an order, an enemy aircraft is perceived within `OVERWATCH_ON` times its range or an enemy ground vehicle (the ambush:
 * card B2) within `AMBUSH_ON` times, and no other enemy ground unit (infantry: the stance would hold its fire) is within its range (a Lancer that has ground work to do keeps its guns for it). Off again
 * when no aircraft is within `OVERWATCH_OFF` times its range and no vehicle within `AMBUSH_OFF` times, or an enemy ground unit it could not shoot has come into range. A vehicle already in range does not
 * turn the stance off: it is what the stance fires at. The vehicle distances are shorter than the aircraft ones (a vehicle about to come into reach, not any vehicle in the neighbourhood): with the
 * aircraft distances the Argent computer stopped researching the Logistics AI in the three-player check match (0 of 8 seeds against 3 of 8; docs/components/overwatch.md).
 * The two distances differ so the stance does not flap. The unit is not sent back to its team (`NO_REJOIN`); the team's next order turns the stance off by itself (combat/overwatch.ts).
 */
const OVERWATCH_ON = 2;
const OVERWATCH_OFF = 4;
const AMBUSH_ON = 1.25;
const AMBUSH_OFF = 2;
const overwatch: UnitRule = (env, ai, src, def) => {
  const ow = src.components.find((c) => c.type === 'overwatch') as unknown as { watching(): boolean } | undefined;
  const brain = src.slots.ai;
  if (ow === undefined || brain === undefined || src.containedBy !== null) return null; // a press is refused inside a container
  const range = src.slots.weapons?.maxRange() ?? 0;
  if (!(range > 0)) return null;
  const on = ow.watching();
  if (!on && brain.goal().kind !== 'idle') return null;
  let targetNear = false;
  let groundNear = false;
  for (const o of env.foes) {
    if (!isUnit(o) || !perceives(o)) continue;
    const dx = o.pos.x - src.pos.x;
    const dy = o.pos.y - src.pos.y;
    const d2 = dx * dx + dy * dy;
    const reach = (on ? OVERWATCH_OFF : OVERWATCH_ON) * range;
    if (o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget')) {
      if (d2 <= reach * reach) targetNear = true;
    } else if (isVehicle(o)) {
      const near = (on ? AMBUSH_OFF : AMBUSH_ON) * range;
      if (d2 <= near * near) targetNear = true; // a vehicle about to come into range: the ambush
    } else if (d2 <= range * range) groundNear = true;
  }
  const want = targetNear && !groundNear;
  return want !== on ? powerOrder(ai, src, def, null) : null;
};

// ---- the Wraith's Blink and Override (combat/blink.ts, combat/override.ts, docs/components/blink-override.md) ---------------------------------------------------------------

/** Escape: the unit is below this share of its health with an armed enemy this close. */
const BLINK_ESCAPE_HEALTH = 0.4;
const BLINK_ESCAPE_FOES = 150;
/** The ring a blink point is looked for on: this far from the unit (inside its range), and in the nearer rings after it for an approach. */
const BLINK_STEPS: readonly number[] = [190, 140, 90];
/** How far past its Override range the unit looks for a defence it can blink into reach of. */
const OVERRIDE_EXTRA = 200;
/** An approach point ends this much inside the Override range, so the centre-to-centre test passes with room. */
const OVERRIDE_MARGIN = 10;
/** Own units a defence must have in its range before it is worth turning. */
const OVERRIDE_OWN_UNITS = 2;
const D = 0.7071067811865476;
/** The eight directions of the escape, in a fixed order (ties go to the first). */
const EIGHT: readonly (readonly [number, number])[] = [[1, 0], [D, D], [0, 1], [-D, D], [-1, 0], [-D, -D], [0, -1], [D, -D]];

const overrideRangeOf = (src: ObjectView): number => (src.template.components.find((c) => c.type === 'override')?.config as { range?: number } | undefined)?.range ?? 0;
const isDefence = (o: ObjectView): boolean => isStructure(o) && o.template.kinds.includes('canAttack') && o.template.kinds.includes('fsBaseDefense');

/** Whether the unit's Override is ready now. */
function overrideReady(ai: AiPlayer, src: ObjectView): boolean {
  for (const def of ai.w.content.specialPowers.values()) {
    if (def.power !== 'override') continue;
    for (const slot of ai.w.powers.modulesOf(ai.player, def.id)) if (slot.object.id === src.id && slot.isReady()) return true;
  }
  return false;
}

/** The most costly enemy defence within `reach` of the unit that has at least `OVERRIDE_OWN_UNITS` own units inside its own range; ties go to the lower id. */
function bestDefence(env: Env, ai: AiPlayer, src: ObjectView, reach: number): ObjectView | null {
  let best: ObjectView | null = null;
  let bestCost = -1;
  for (const o of env.foes) {
    if (!isDefence(o) || !perceives(o) || !near(o.pos, src.pos, reach)) continue;
    const r = o.slots.weapons?.maxRange() ?? 0;
    if (!(r > 0)) continue;
    let own = 0;
    for (const u of ai.tv.mine) if (u.id !== src.id && isUnit(u) && isAlive(u) && !isUnderConstruction(u) && near(u.pos, o.pos, r)) own++;
    if (own < OVERRIDE_OWN_UNITS) continue;
    const c = costOf(ai, o);
    if (c > bestCost) { best = o; bestCost = c; }
  }
  return best;
}

/**
 * The Wraith's Override (`override`): the most costly enemy defence in reach that the unit's wave stands in the range of. In Override range it is turned; past it the unit's Blink rule brings the
 * unit in (`blink`), and this rule waits.
 */
const override: UnitRule = (env, ai, src, def) => {
  const range = overrideRangeOf(src);
  const t = bestDefence(env, ai, src, range + OVERRIDE_EXTRA);
  return t !== null && near(t.pos, src.pos, range) && fits(ai, src, def, t) ? atObject(ai, src, def, t) : null;
};

/**
 * The Wraith's Blink (`blink`). Escape: below `BLINK_ESCAPE_HEALTH` of its health with an armed enemy within `BLINK_ESCAPE_FOES`, it blinks to the legal point of the eight directions that is
 * farthest from the armed enemies it sees (and farther than where it stands). Approach: with its Override ready and a worthwhile defence past Override range but within reach of a blink, it
 * blinks to the legal point that puts it inside Override range. Every point goes through the power's own verdict (`fits`-style), so the sim accepts what the rule picks.
 */
const blink: UnitRule = (env, ai, src, def) => {
  const body = src.slots.body as { health: number; maxHealth: number } | undefined;
  if (body === undefined || !(body.maxHealth > 0)) return null;
  const legal = (p: Vec2): boolean => ai.w.queries.powerTargetVerdict(ai.player, src, def.id, p) === null;
  const at = (dir: readonly [number, number], step: number): Vec2 => ({ x: src.pos.x + dir[0] * step, y: src.pos.y + dir[1] * step });
  let nearestGun = Number.POSITIVE_INFINITY;
  for (const g of env.guns) if (perceives(g)) nearestGun = Math.min(nearestGun, dist2(g.pos, src.pos));
  if (body.health < body.maxHealth * BLINK_ESCAPE_HEALTH && nearestGun <= BLINK_ESCAPE_FOES * BLINK_ESCAPE_FOES) {
    let best: Vec2 | null = null;
    let bestScore = nearestGun;
    for (const dir of EIGHT) {
      const p = at(dir, BLINK_STEPS[0] as number);
      let score = Number.POSITIVE_INFINITY;
      for (const g of env.guns) if (perceives(g) && near(g.pos, src.pos, 700)) score = Math.min(score, dist2(g.pos, p));
      if (score > bestScore && legal(p)) { best = p; bestScore = score; }
    }
    if (best !== null) return powerOrder(ai, src, def, { pos: best });
  }
  if (!overrideReady(ai, src)) return null;
  const range = overrideRangeOf(src);
  const t = bestDefence(env, ai, src, range + OVERRIDE_EXTRA);
  if (t === null || near(t.pos, src.pos, range)) return null;
  const reach = range - OVERRIDE_MARGIN;
  const len = Math.sqrt(dist2(t.pos, src.pos));
  const toward: readonly [number, number] = [(t.pos.x - src.pos.x) / len, (t.pos.y - src.pos.y) / len];
  let best: Vec2 | null = null;
  let bestD = Number.POSITIVE_INFINITY;
  for (const dir of [toward, ...EIGHT]) {
    for (const step of BLINK_STEPS) {
      const p = at(dir, step);
      const d = dist2(p, t.pos);
      if (d < bestD && d <= reach * reach && legal(p)) { best = p; bestD = d; }
    }
  }
  return best === null ? null : powerOrder(ai, src, def, { pos: best });
};

// ---- the Mender's Recall and the Vigil's Projector (combat/recall.ts, combat/projector.ts, docs/components/recall-projector.md) -----------------------------------------------

/** Recall: the carried infantry hold less than this share of their health, or the carrier itself holds less than `RECALL_SELF`. */
const RECALL_CARRIED = 0.5;
const RECALL_SELF = 0.3;
/** Projector: at least this many perceived enemy vehicles stand in the front arc, each inside its own weapon range of the unit. One: in real matches a Vigil sees raiders and a push's vanguard one tank at a time, so a threshold of two fired in a match only by chance. */
const PROJECTOR_FOES = 1;

const healthShare = (o: ObjectView): { health: number; max: number } => {
  const b = o.slots.body as { health: number; maxHealth: number } | undefined;
  return { health: b?.health ?? 0, max: b?.maxHealth ?? 0 };
};

/**
 * The Mender's Recall (`recall`): the infantry it carries hold under half of their health between them, or the Mender itself is under 30% of its own. The press goes through the power's own
 * verdict (carries somebody, a finished own Muster Point with an exit and room), so the sim accepts what the rule sends. The Mender then goes back to its team.
 */
const recall: UnitRule = (_env, ai, src, def) => {
  if (src.containedBy !== null) return null;
  let health = 0;
  let max = 0;
  for (const id of src.slots.contain?.passengers() ?? []) {
    const r = ai.w.get(id);
    if (r === undefined) continue;
    const h = healthShare(r);
    health += h.health;
    max += h.max;
  }
  if (!(max > 0)) return null;
  const self = healthShare(src);
  const hurt = health < max * RECALL_CARRIED || (self.max > 0 && self.health < self.max * RECALL_SELF);
  return hurt && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, src.pos) === null ? powerOrder(ai, src, def, null) : null;
};

/**
 * The Vigil's Projector (`projector`): the unit is not walking anywhere (its team may be attack-moving: a stopped unit is fighting), and at least `PROJECTOR_FOES` perceived enemy ground vehicles stand in its front 120 degrees, each
 * within its own weapon range of the unit. Through the power's verdict (the ground ahead is clear). The Vigil stays where it is after the press (`NO_REJOIN`): the wall is in front of it.
 */
const projector: UnitRule = (env, ai, src, def) => {
  const brain = src.slots.ai;
  if (brain === undefined || src.containedBy !== null) return null;
  const goal = brain.goal().kind;
  if (goal === 'move') return null;
  const loco = src.slots.locomotion?.state();
  if (loco === 'moving' || loco === 'waitingForPath') return null;
  let foes = 0;
  for (const o of env.foes) {
    if (!isVehicle(o) || o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget') || !perceives(o)) continue;
    const range = o.slots.weapons?.maxRange() ?? 0;
    const vx = o.pos.x - src.pos.x;
    const vy = o.pos.y - src.pos.y;
    const d2 = vx * vx + vy * vy;
    if (!(range > 0) || d2 > range * range || !inFrontArc(src, vx, vy, d2, COS_HALF_FRONT)) continue;
    foes++;
  }
  return foes >= PROJECTOR_FOES && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, src.pos) === null ? powerOrder(ai, src, def, null) : null;
};

/** Project (the Fray Mirage's decoy column, F10): at least this many perceived enemy ground units stand within `PROJECT_REACH` of the Mirage. */
const PROJECT_FOES = 2;
const PROJECT_REACH = 400;

/**
 * The Mirage's Project (`project`): four Ghosts in a column ahead of it, when at least `PROJECT_FOES` perceived enemy ground vehicles or infantry stand within `PROJECT_REACH` of it, so the
 * column draws fire when there is fire to draw. Through the power's own verdict. The power's reload is no reason to press it: no enemy near, no press.
 */
const project: UnitRule = (env, ai, src, def) => {
  if (src.containedBy !== null) return null;
  let foes = 0;
  for (const o of env.foes) {
    if (!(isVehicle(o) || isInfantry(o)) || o.layer === 'air' || hasStatus(o.status as unknown as BitWords, 'airborneTarget') || !perceives(o) || !near(o.pos, src.pos, PROJECT_REACH)) continue;
    foes++;
  }
  return foes >= PROJECT_FOES && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, src.pos) === null ? powerOrder(ai, src, def, null) : null;
};

// ---- the Mantis's Perch and the Shrike's trip to the Mesh (combat/perch.ts, combat/meshReload.ts, docs/components/perch.md) ------------------------------------------------------

/** The perched range is the unit's range times this (the game data's `perched` row: +40 percent). */
const PERCHED_RANGE = 1.4;
/** An enemy anti-air this much beyond the perched range keeps the unit in the air. */
const PERCH_AIR_MARGIN = 100;
/** A Shrike sent to the Mesh gives up the trip after this long (60 s). */
const REFILL_MAX_TICKS = 1800;
/** Medevac: a hurt infantry within this distance of a Mender of its team is ordered into it; an entry order not done in this long is dropped (20 s). */
const MEDEVAC_REACH = 300;
const BOARD_MAX_TICKS = 600;

const shootsAir = (ai: AiPlayer, o: ObjectView): boolean => {
  if (!o.template.kinds.includes('canAttack')) return false;
  for (const set of o.template.weaponSets ?? []) {
    for (const w of set.weapons) if (ai.w.content.weapons?.get(w.ref)?.targets.includes('airborneVehicle') === true) return true;
  }
  return false;
};

/**
 * The Mantis's Perch (`perch`, a toggle). It lands where it is when it is idle (a home guard at its spot), or engaged with a ground target, and no perceived enemy anti-air stands within its
 * perched range plus `PERCH_AIR_MARGIN`. Through the power's own verdict (in the air, free, a legal spot). The Mantis stays down after the press (`NO_REJOIN`): the team's next order lifts it.
 */
const perch: UnitRule = (env, ai, src, def) => {
  const p = src.components.find((c) => c.type === 'perch') as unknown as { perched(): boolean; landing(): boolean } | undefined;
  const brain = src.slots.ai;
  if (p === undefined || p.perched() || p.landing() || brain === undefined || src.containedBy !== null) return null;
  const range = src.slots.weapons?.maxRange() ?? 0;
  if (!(range > 0)) return null;
  const victim = victimOf(ai, src);
  const fighting = victim !== null && isFoe(ai, victim) && victim.layer !== 'air' && !hasStatus(victim.status as unknown as BitWords, 'airborneTarget');
  if (!fighting && !(brain.isIdle() && victim === null)) return null;
  const reach = range * PERCHED_RANGE + PERCH_AIR_MARGIN;
  for (const o of env.foes) if (perceives(o) && shootsAir(ai, o) && near(o.pos, src.pos, reach)) return null;
  return ai.w.queries.powerTargetVerdict(ai.player, src, def.id, src.pos) === null ? powerOrder(ai, src, def, null) : null;
};

// ---- the Comet's line run (combat/lineRun.ts, docs/components/line-run.md) ------------------------------------------------------------------------------------------------

/** The line goes through each of the this many most valuable perceived enemies, a cluster each (a seed within `LINE_SEPARATE` of one already taken is the same cluster). */
const LINE_CLUSTERS = 3;
const LINE_SEPARATE = 120;
/** The line starts this far short of the cluster, on the side of the AI's headquarters, and is `LINE_LENGTH` long (the cap of the button is 1600). */
const LINE_APPROACH = 200;
const LINE_LENGTH = 400;
/** The bombs, evenly from A to B (the component's own `bombs`), and the reach of each: enemy value within it of a drop point counts. */
const LINE_BOMBS = 6;
const LINE_REACH = 60;
/** Own value on the same drop points counts against the line this many times over; the best line is flown when its score is at least `LINE_MIN_SCORE` credits. */
const LINE_OWN_WEIGHT = 2;
const LINE_MIN_SCORE = 2000;
/** The Cinder is Firestorm's raider (2050-generals-kiln-fray-null.md, KI3): its line goes through the enemy's harvesters when it sees any, and is flown for a smaller score (one harvester and what stands by it). */
const RAIDER = /\.Cinder$/;
const RAID_MIN_SCORE = 500;

/**
 * The Comet's line run (`lineRun`). For each of the three most valuable perceived enemy objects (ties to the lower id; one per cluster), a line from `LINE_APPROACH` short of it, on the side of the
 * AI's headquarters, through it, `LINE_LENGTH` long. Its score is the value of the enemy objects within `LINE_REACH` of the six drop points (each counted once) minus `LINE_OWN_WEIGHT` times the
 * value of the AI's own objects there; the best line goes when its score is at least `LINE_MIN_SCORE`. Every line goes through the power's own verdict (the length cap, the ammunition, a free
 * aircraft), so the sim accepts what the rule picks. The Comet is then busy until the end of the line and goes home by itself.
 */
/** Whether a point lies within `LINE_REACH` of one of the six drop points of the line from `a` along the unit direction (ux, uy), `LINE_LENGTH` long. */
function onLine(p: Vec2, a: Vec2, ux: number, uy: number): boolean {
  for (let i = 0; i < LINE_BOMBS; i++) {
    const s = (LINE_LENGTH * i) / (LINE_BOMBS - 1);
    if (near(p, { x: a.x + ux * s, y: a.y + uy * s }, LINE_REACH)) return true;
  }
  return false;
}

const lineRun: UnitRule = (env, ai, src, def) => {
  let hq: Vec2 = src.pos;
  for (const o of ai.tv.mine) if (isStructure(o) && isAlive(o) && isCommandCenterTemplate(o.template)) { hq = o.pos; break; }
  // 2050 (weighted targets): the line's cluster is taken within the enemy this sortie's draw picked; the bombs of a line still hit whoever is under them. Zero Hour: any enemy.
  const aim = ai.enemy.weighted() ? ai.enemy.airTarget() : undefined;
  const seeds: { o: ObjectView; cost: number }[] = [];
  for (const o of env.foes) {
    if (!perceives(o) || (aim !== undefined && o.owner !== aim)) continue;
    const cost = costOf(ai, o);
    if (cost > 0) seeds.push({ o, cost });
  }
  seeds.sort((a, b) => b.cost - a.cost || a.o.id - b.o.id);
  const raid = RAIDER.test(src.template.id);
  const raidSeeds = raid ? seeds.filter((s) => isHarvesterTemplate(s.o.template)) : [];
  const taken: ObjectView[] = [];
  for (const s of raidSeeds.length > 0 ? raidSeeds : seeds) {
    if (taken.length >= LINE_CLUSTERS) break;
    if (taken.some((t) => near(t.pos, s.o.pos, LINE_SEPARATE))) continue;
    taken.push(s.o);
  }
  if (aim !== undefined && taken.length === 0) {
    ai.enemy.endAirWave(); // nothing of the drawn enemy to aim at: the next pass draws again
    return null;
  }
  let best: { a: Vec2; b: Vec2 } | null = null;
  let bestScore = (raidSeeds.length > 0 ? RAID_MIN_SCORE : LINE_MIN_SCORE) - 1;
  for (const c of taken) {
    const dx = c.pos.x - hq.x;
    const dy = c.pos.y - hq.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    if (!(d > 0)) continue;
    const ux = dx / d;
    const uy = dy / d;
    const a: Vec2 = { x: c.pos.x - ux * LINE_APPROACH, y: c.pos.y - uy * LINE_APPROACH };
    const b: Vec2 = { x: a.x + ux * LINE_LENGTH, y: a.y + uy * LINE_LENGTH };
    let score = 0;
    for (const o of env.foes) if (perceives(o) && onLine(o.pos, a, ux, uy)) score += costOf(ai, o);
    for (const o of ai.tv.mine) if (o.id !== src.id && isAlive(o) && onLine(o.pos, a, ux, uy)) score -= LINE_OWN_WEIGHT * costOf(ai, o);
    if (score > bestScore && ai.w.queries.powerTargetVerdict(ai.player, src, def.id, a, b) === null) { best = { a, b }; bestScore = score; }
  }
  if (best === null) return null;
  ai.enemy.endAirWave(); // a line is ordered: the next sortie draws its enemy again
  return powerOrder(ai, src, def, { pos: best.a, to: best.b });
};

/** Purge from the first heat tier onward if a visible ground enemy is within the blast's radius. */
const thermalPurge: UnitRule = (env, ai, src, def) => {
  const heat = src.components.find((c) => c.type === 'heat') as unknown as { heat: number; cap(): number } | undefined;
  if (heat === undefined || heat.heat < 0.25 * heat.cap()) return null;
  const entry = src.template.components.find((c) => c.type === 'power.thermalPurge');
  const cfg = entry?.config as ThermalPurgeConfig | undefined;
  const weapon = cfg === undefined ? undefined : ai.w.content.weapons?.get(cfg.weapon);
  if (weapon === undefined) return null;
  const enemy = env.foes.some((o) => o.containedBy === null && o.layer !== 'air' && !hasStatus(o.status as unknown as BitWords, 'airborneTarget')
    && near(o.pos, src.pos, weapon.primaryRadius) && perceives(o) && ai.w.vision.sightOf(ai.player, o) === 'visible');
  return enemy ? powerOrder(ai, src, def, null) : null;
};

/** Powers that don't interrupt the unit's orders and therefore don't need a rejoin. */
const NO_REJOIN: ReadonlySet<string> = new Set(['brace', 'overwatch', 'projector', 'perch', 'harpoon', 'yank', 'flashover', 'auditMark', 'thermalPurge', 'poweredWeaponMode', 'weaponMode']);

/** The unit-hosted powers and their rules. */
const UNIT_RULES: Readonly<Record<string, UnitRule>> = {
  infantryCaptureBuilding: capture,
  stealthCaptureBuilding: capture,
  remoteDisableVehicle: disableVehicle,
  hackerDisableBuilding: disableBuilding,
  remoteStealCash: stealCash,
  missileDefenderLaserGuidedMissiles: paint,
  timedCharges: charge,
  remoteCharges: charge,
  boobyTrap: charge,
  tankHunterTntAttack: thermite,
  thermiteDrop: area,
  thermalPurge,
  disguiseAsVehicle: disguise,
  feedHijack,
  sensorStake,
  poweredWeaponMode: highDraw,
  pounce,
  weaponMode: flakMode,
  brace,
  overwatch,
  blink,
  override,
  recall,
  projector,
  perch,
  project,
  lineRun,
  deepBore: (env, ai, src, def) => deepBoreOrder(ai, src, def, env.foes),
  harpoon: (env, ai, src, def) => harpoonOrder(ai, src, def, env.foes),
  yank: (env, ai, src, def) => yankOrder(ai, src, def, env.foes),
  flashover: (env, ai, src, def) => flashoverOrder(ai, src, def, env.foes),
  auditMark: (env, ai, src, def) => auditOrder(ai, src, def, env.foes),
  grapple: (env, ai, src, def) => grappleOrder(ai, src, def, env.foes),
  silence: (env, ai, src, def) => silenceOrder(ai, src, def, env.foes),
};

/** The engine plans that already decide these powers (`powers.ts`), with the arguments the plan's script action would give them. */
const GLOBAL_PLANS: Readonly<Record<string, GlobalPlan>> = {
  jetPack: (ai, p) => planJetPack(ai, [p, JET_MAX_DEFENCE]),
  blackout: (ai, p) => planBlackout(ai, [p, BLACKOUT_MIN_ENGAGED, BLACKOUT_REACH]),
  hackPower: (ai, p) => planHack(ai, [p, 'power', HACK_MIN_HACKERS]),
  cashHack: (ai, p) => planHack(ai, [p, 'cash', HACK_MIN_HACKERS]),
};

/** The enter button a unit hunts with (hijack, sabotage or car bomb): the button of its command set whose action is one of those, and its kind. */
function enterButtonOf(ai: AiPlayer, src: ObjectView): { readonly id: string; readonly kind: EnterCollideKind } | null {
  const set = src.commandSet === null ? undefined : ai.w.content.commandSets.get(src.commandSet);
  for (const s of set?.slots ?? []) {
    const c = ai.w.content.commands.get(s.command);
    const kind = c === undefined ? undefined : ENTER_COLLIDE_KINDS.find((k) => ENTER_COLLIDE_ACTIONS[k] === c.action);
    if (c !== undefined && kind !== undefined) return { id: c.id, kind };
  }
  return null;
}

const SABOTAGE_KINDS: readonly string[] = ['commandCenter', 'fsSupplyCenter', 'fsInternetCenter', 'fsFactory', 'fsSuperweapon'];
/** What a hunt with each enter button looks for, in reach: an enemy vehicle with no escort (hijack), a sabotage target (a power plant or a building of the sabotage kinds), a neutral building (car bomb). */
const HUNT_TARGET: Readonly<Record<EnterCollideKind, (env: Env, o: ObjectView) => boolean>> = {
  hijack: (env, o) => isVehicle(o) && !escorted(env, o),
  sabotage: (_env, o) => isStructure(o) && (isPowerTemplate(o.template) || SABOTAGE_KINDS.some((k) => o.template.kinds.includes(k))),
  carBomb: (_env, o) => isStructure(o) && o.owner === 0,
  tap: (_env, o) => isStructure(o),
  latch: (_env, o) => isVehicle(o),
};

/** The live, finished objects of one owner's list, in id order. */
function finishedOf(list: readonly ObjectView[]): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of list) if (isAlive(o) && !isUnderConstruction(o)) out.push(o);
  return out;
}

/** One list in ascending id from lists that are each in ascending id: the order a sort of the whole table gave. */
function mergeById(lists: readonly (readonly ObjectView[])[]): ObjectView[] {
  const out: ObjectView[] = [];
  const at = lists.map(() => 0);
  for (;;) {
    let pick = -1;
    let pickId = Number.POSITIVE_INFINITY;
    for (let i = 0; i < lists.length; i++) {
      const list = lists[i] as readonly ObjectView[];
      const j = at[i] as number;
      if (j >= list.length) continue;
      const id = (list[j] as ObjectView).id;
      if (id < pickId) { pick = i; pickId = id; }
    }
    if (pick < 0) return out;
    out.push((lists[pick] as readonly ObjectView[])[at[pick] as number] as ObjectView);
    at[pick] = (at[pick] as number) + 1;
  }
}

/**
 * The per-tick environment, built once per tick and shared by the rules. Sorted by id: the rules' tie-breaks depend on it.
 * `foes` comes from each enemy player's own id-ordered list, merged in id order (the order the whole-table sort gave). `guns` is the enemy structures that fire, plus the
 * objective structures that fire on this player (an unheld one, or one a non-enemy holds); both lists are merged on first use, so a map with no objective structure and no rule
 * that asks for a gun still takes no full scan. `hostile` (foes plus the neutral objects) is read by two rules only, so it is built when one first asks.
 */
// persist: cache - per AiPlayer and tick, rebuilt from the world on a miss; a load makes a new AiPlayer, so it never reads a stale entry
const envCache = new WeakMap<AiPlayer, { tick: number; env: Env }>();
export function envOf(ai: AiPlayer): Env {
  const hit = envCache.get(ai);
  if (hit !== undefined && hit.tick === ai.tick) return hit.env;
  const foes: ObjectView[] = [];
  const enemyGuns: ObjectView[] = [];
  const enemyLists: ObjectView[][] = [];
  for (let p = 1; p < ai.w.players.length; p++) {
    if (p === ai.player || ai.w.relationship(ai.player, p) !== 'enemies') continue;
    enemyLists.push(finishedOf(ai.w.objectsOf(p)));
  }
  for (const o of mergeById(enemyLists)) {
    foes.push(o);
    if (shootsGround(ai, o)) enemyGuns.push(o);
  }
  const env = {
    foes,
    enemyGuns,
    gunsList: null as readonly ObjectView[] | null,
    hostileList: null as readonly ObjectView[] | null,
    get guns(): readonly ObjectView[] {
      if (this.gunsList !== null) return this.gunsList;
      const enemy = new Set(this.enemyGuns.map((o) => o.id));
      const objective = objectiveGuns(ai).filter((o) => !enemy.has(o.id));
      return (this.gunsList = objective.length === 0 ? this.enemyGuns : [...this.enemyGuns, ...objective].sort((a, b) => a.id - b.id));
    },
    get hostile(): readonly ObjectView[] {
      return (this.hostileList ??= mergeById([this.foes, finishedOf(ai.w.objectsOf(0))]));
    },
  };
  envCache.set(ai, { tick: ai.tick, env });
  return env;
}

/**
 * The table key of a power's kind. The sim stores the engine's canonical kinds (a Bison's thermite drop is `helixNapalmBomb`), and the tables are keyed by the neutral names
 * the content and mechanics.ts use (`thermiteDrop`): the map between them is the packs' alias table, read backwards.
 */
const tableKey = (kind: string): string => (Object.hasOwn(SPECIAL_POWER_NEUTRAL, kind) ? (SPECIAL_POWER_NEUTRAL[kind] ?? kind) : kind);
const unitRuleOf = (kind: string): UnitRule | undefined => (Object.hasOwn(UNIT_RULES, tableKey(kind)) ? UNIT_RULES[tableKey(kind)] : undefined);
const globalPlanOf = (kind: string): GlobalPlan | undefined => (Object.hasOwn(GLOBAL_PLANS, tableKey(kind)) ? GLOBAL_PLANS[tableKey(kind)] : undefined);

/** A unit-hosted power and its rule: one entry of the doctrine's unit-power list. */
export interface UnitPower {
  readonly def: SpecialPowerDef;
  readonly rule: UnitRule;
}

/**
 * The unit-hosted powers whose rule exists, in id order. Membership and order come from the rules, which do not change in a game, so the list is built once per
 * AI. It holds the definitions themselves, never values copied from them: a live tuning change (`specialPowers.reloadMs`, `content/liveFields.ts`) updates the
 * definition in place, and the rules and the power slots read the current values through the same object.
 */
// persist: cache - per AiPlayer and derived from the content; a load makes a new AiPlayer, so it never reads a stale list
const unitPowersCache = new WeakMap<AiPlayer, readonly UnitPower[]>();
export function unitPowersOf(ai: AiPlayer): readonly UnitPower[] {
  const hit = unitPowersCache.get(ai);
  if (hit !== undefined) return hit;
  const list: UnitPower[] = [];
  for (const def of [...ai.w.content.specialPowers.values()].sort((a, b) => cmp(a.id, b.id))) {
    const rule = unitRuleOf(def.power);
    if (rule !== undefined) list.push({ def, rule });
  }
  unitPowersCache.set(ai, list);
  return list;
}

/** A hacker's Tap as the AI reads it (the sim's TapBody, tap/index.ts): the structure it is inside (0 when free), its faction's settings, and the hacker's owner. */
interface TapView {
  readonly hacker: ObjectId; readonly tapper: number; readonly building: ObjectId; readonly marked: boolean;
  readonly effect: string; readonly limit: number; readonly flushRange: number;
  readonly since: number; readonly periodTicks: number; readonly held: number;
}
function tapViewOf(o: ObjectView): TapView | undefined {
  const c = o.components.find((x) => x.type === 'tap') as unknown as { building: ObjectId; marked: boolean; since: number; held: number; cfg: { effect: string; limit: number; flushRange: number; periodTicks: number } } | undefined;
  return c === undefined ? undefined : {
    hacker: o.id, tapper: o.owner, building: c.building, marked: c.marked, effect: c.cfg.effect, limit: c.cfg.limit, flushRange: c.cfg.flushRange,
    since: c.since, periodTicks: c.cfg.periodTicks, held: c.held,
  };
}
/** The hacker template of this player's faction: the first hacker of its teams (a unit with a Tap component). Null: the faction has none. */
function hackerOf(ai: AiPlayer): { readonly template: TemplateDef } | null {
  for (const team of ai.def.teams) {
    for (const u of team.units) {
      const template = ai.tpl(u.template);
      if (template !== undefined && template.components.some((c) => c.type === 'tap')) return { template };
    }
  }
  return null;
}
/**
 * The loss budget of the team that fields this hacker (a plan team with a `lossBudget`, compiled to `onUnitDestroyed: "Lost <team>"` and a sibling script `Budget <team>` that holds while the
 * budget is not spent), or null when no team that fields it has one. A hacker the flush trains is bought outside that team, so it is charged to the same counter: `spend` runs the team's
 * own loss script. The plan's own rebuilds read the same counter, so team size plus budget is what a side ever builds of the hacker.
 */
function lossBudgetOf(ai: AiPlayer, template: TemplateDef): { hasRoom(): boolean; spend(): void } | null {
  for (const team of ai.def.teams) {
    const lost = team.onUnitDestroyed;
    if (lost === null || lost === '' || !lost.startsWith(LOST_PREFIX) || !team.units.some((u) => u.template === template.id)) continue;
    const lostScript = ai.rules.scriptNamed(lost);
    const budgetScript = ai.rules.scriptNamed(BUDGET_PREFIX + lost.slice(LOST_PREFIX.length));
    if (lostScript === undefined || budgetScript === undefined) continue;
    return { hasRoom: () => ai.rules.evaluateConditions(budgetScript.def, null), spend: () => ai.rules.runActionsOn(lostScript.def.then, null) };
  }
  return null;
}
const LOST_PREFIX = 'Lost ';
const BUDGET_PREFIX = 'Budget ';
/** The Taps that are inside a live structure now (the hackers that went in and have not died with, or flushed out of, it). */
function placedTaps(ai: AiPlayer): TapView[] {
  const out: TapView[] = [];
  for (const o of ai.w.objects()) {
    const t = tapViewOf(o);
    if (t === undefined || t.building === 0 || !isAlive(o)) continue;
    const b = ai.w.get(t.building);
    if (b !== undefined && isAlive(b)) out.push(t);
  }
  return out;
}

/**
 * The order a Tap target is chosen by, smaller first (null: not a target for this effect). Argent's shells want production, then power (a shell near a factory); Fray's disable
 * wants power, then the headquarters, then production; Kiln's siphon wants the structure furthest from the enemy's detectors (a steady drip nobody marks); the rest by distance.
 */
function tapKey(effect: string, h: ObjectView, o: ObjectView, detectors: readonly ObjectView[]): number[] | null {
  const d = dist2(h.pos, o.pos);
  if (effect === 'shell') return [hasComponent(o, 'production') ? 0 : isPowerTemplate(o.template) ? 1 : 2, d];
  if (effect === 'disable') return [isPowerTemplate(o.template) ? 0 : isCommandCenterTemplate(o.template) ? 1 : hasComponent(o, 'production') ? 2 : 3, d];
  if (effect === 'siphon') {
    let nearestDetector = detectors.length === 0 ? 0 : Number.POSITIVE_INFINITY;
    for (const x of detectors) nearestDetector = Math.min(nearestDetector, dist2(x.pos, o.pos));
    return [-nearestDetector, d];
  }
  // the Null Directive's power Tap: a power plant first (half its output), then a factory (the slow costs the enemy most there), then the nearest of the rest (it still draws power and slows)
  if (effect === 'power') return [isPowerTemplate(o.template) ? 0 : hasComponent(o, 'production') ? 1 : 2, d];
  return [0, d];
}

/** Lexicographic order of two keys (negative when `a` comes first). */
function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0;
    const y = b[i] ?? 0;
    if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}

/** The wreck component of a view: what the wall reads (scrap/index.ts `WreckBody`). */
interface WreckView { readonly expireTick: number; readonly towedBy: number; readonly setDownBy: number }
const wreckBodyOf = (o: ObjectView): WreckView | undefined => o.components.find((c) => c.type === 'wreck') as unknown as WreckView | undefined;
/** The Tinker's tow config (its template's `wreckTow` component), or undefined when it has none. */
const towCfgOf = (o: ObjectView): WreckTowConfig | undefined => (o.template.components.find((c) => c.type === 'wreckTow') as unknown as { config?: WreckTowConfig } | undefined)?.config;

export class Abilities {
  /** The last order each team instance was given: the team's current order, by team key (`proto.instance`). */
  readonly orders = new Map<string, Command>();
  /** Units that fired and go back to their team's order when they are free. */
  readonly pending = new Map<ObjectId, Pending>();
  /** The Tap missions open, by hacker (taps.ts). Saved and hashed only while one is open. */
  readonly missions = new Map<ObjectId, Mission>();
  /** The flush missions open, by hacker (section 5 (c)). Saved and hashed only while one is open. */
  readonly flushes = new Map<ObjectId, FlushMission>();
  /** Structures a mission failed on (refused, or the hacker stood outside idle) and the tick they are open to a mission again. Hashed only while non-empty. */
  readonly targetCooldown = new Map<ObjectId, number>();
  /** The units the sim refused a doctrine order of this tick (`noteRefusals`); read by the missions in the same update. */
  private refusedNow = new Set<ObjectId>();
  /** A source whose order was refused is not asked again before this tick. */
  readonly retryAt = new Map<ObjectId, number>();
  /** How many refusals a source has had in a row (0: none): the next wait is `RETRY_TICKS` doubled that many times. Hashed only while non-empty. */
  readonly refusedCount = new Map<ObjectId, number>();
  /** The sources given a doctrine order last tick: one the sim did not refuse this tick was accepted. Hashed only while non-empty. */
  readonly justGiven = new Set<ObjectId>();
  /** Shrikes sent to the Mesh to reload, with the tick they were sent (meshRefill). Saved and hashed only while non-empty. */
  readonly refilling = new Map<ObjectId, number>();
  /** Hurt infantry on their way into a Mender (medevac), by rider, with the tick the order was given. Saved; hashed only while non-empty. */
  readonly boarding = new Map<ObjectId, number>();
  /** True while the controller gives a rejoin order, which must not be taken for the team's order. Set only around that call. */
  private rejoining = false;
  /** True while a mission gives its own order, which the reservation lets through. */
  private internal = false;
  /** The Fray wreck wall's line for the pair of headquarters it was laid for (tow.ts). Saved and hashed while set. */
  line: WallLine | null = null;
  /** The wreck tow in progress (one at a time, tow.ts). Saved and hashed while set. */
  tow: TowMission | null = null;
  /** The doctrine passes of the seam (passes.ts), one of each class in `PASS_CLASSES`, in that order. Each saves its own state and hashes only while it is busy. */
  readonly passes: DoctrinePass[] = PASS_CLASSES.map((C) => new C());

  constructor(private readonly ai: AiPlayer) {}

  private keyOf(id: ObjectId): string | null {
    const t = this.ai.teams.teamOf(id);
    return t === null ? null : `${t.proto}.${t.id}`;
  }

  /**
   * The reservation (FI-5g): a hacker on a Tap mission takes no order of its team. Called for every order the controller gives, before anything else sees it. The order without the
   * reserved units, or null when none is left. The mission's own orders pass (`missionIssue`).
   */
  screen(cmd: Command): Command | null {
    if ((this.missions.size === 0 && this.flushes.size === 0 && this.tow === null && this.refilling.size === 0 && this.boarding.size === 0 && this.passes.length === 0) || this.internal || !('objects' in cmd)) return cmd;
    const free = cmd.objects.filter((id) => !this.reserved(id));
    if (free.length === cmd.objects.length) return cmd;
    return free.length === 0 ? null : ({ ...cmd, objects: free } as Command);
  }

  /** Whether a Tap or flush mission, or a doctrine pass, holds this unit (its own orders pass the reservation). */
  private reserved(id: ObjectId, except?: DoctrinePass): boolean {
    return this.missions.has(id) || this.flushes.has(id) || this.tow?.tinker === id || this.refilling.has(id) || this.boarding.has(id) || this.passHolds(id, except);
  }

  /** Whether a doctrine pass of the seam (passes.ts) holds this unit now. False with no pass on the list. */
  passHolds(id: ObjectId, except?: DoctrinePass): boolean {
    return this.passes.some((p) => p !== except && p.holds(id));
  }

  /** The open missions of every mission holder, for the balance harness: the Tap missions (keyed by hacker), then each pass's own, in list order. */
  openMissions(): readonly PassMission[] {
    const out: PassMission[] = [];
    for (const [unit, m] of this.missions) out.push({ pass: 'taps', unit, start: m.start });
    for (const p of this.passes) out.push(...p.missions());
    return out;
  }

  /** Only a team held by the Kite pass remembers screened intent. A stop can clear that intent even if another reservation overlaps. */
  noteScreenedTeamOrder(team: TeamInstance, cmd: Command): void {
    const ai = this.ai;
    if (this.internal || this.rejoining || cmd.player !== ai.player || ai.w.players[ai.player]?.type !== 'computer') return;
    if (!team.active || !ai.teams.instances.includes(team) || !('objects' in cmd) || cmd.objects.length === 0) return;
    if (cmd.type !== 'stop' && !ORDER_TYPES.has(cmd.type)) return;
    const kite = this.passes.find((p) => p.name === 'kiteForward');
    if (kite === undefined || !cmd.objects.every((id) => ai.teams.teamOf(id) === team && ai.tv.mineById.has(id) && kite.holds(id)
      && (cmd.type === 'stop' || !this.reserved(id, kite)))) return;
    if (ai.teams.liveMembers(team).some((o) => !kite.holds(o.id))) return;
    if ((cmd.type === 'guardArea' || cmd.type === 'attackArea') && !polygonNamed(ai.w, cmd.area)?.length) return;
    if (ai.noRush.allows(cmd)) this.noteOrder(cmd);
  }

  /** A team order becomes the team's current order; `stop` clears it. */
  noteOrder(cmd: Command): void {
    if (this.rejoining) return;
    if (cmd.type !== 'stop' && !ORDER_TYPES.has(cmd.type)) return;
    const first = 'objects' in cmd ? cmd.objects[0] : undefined;
    if (first === undefined) return;
    const key = this.keyOf(first);
    if (key === null) return;
    if (cmd.type === 'stop') this.orders.delete(key);
    else this.orders.set(key, cmd);
  }

  /** One doctrine tick (every tick, while on): settle the units that fired, then the rules. */
  update(): void {
    const tick = this.ai.tick;
    this.noteRefusals(tick);
    this.settle(tick);
    this.unitRules(tick);
    this.teamRules(tick);
    this.meshRefill(tick);
    this.medevac(tick);
    this.tapMissions(tick);
    this.flushMissions(tick);
    this.towMissions(tick);
    this.overcharge(tick);
    if (tick % SCAN_TICKS === 0) {
      this.globalPlans();
      this.forgetDeadTeams();
      this.flush(tick);
      this.towRule(tick);
    }
    if (this.passes.length > 0) {
      const ctx: PassContext = { ai: this.ai, tick, issue: (cmd) => this.missionIssue(cmd), refused: (id) => this.refusedNow.has(id), backedOff: (id) => this.refusedNow.has(id) || (this.retryAt.get(id) ?? 0) > tick, reserved: (id) => this.reserved(id), rejoin: (id) => { const o = this.ai.tv.mineById.get(id); if (o !== undefined) this.rejoin(o); } };
      for (const p of this.passes) p.update(ctx);
    }
  }

  /** A source's order is refused: it is not asked again for 150 ticks, then 300, 600 ... 3600 (reset when an order of it goes unrefused, `noteRefusals`). */
  private refuse(id: ObjectId, tick: number): void {
    const n = this.refusedCount.get(id) ?? 0;
    this.refusedCount.set(id, n + 1);
    this.retryAt.set(id, tick + Math.min(RETRY_MAX_TICKS, RETRY_TICKS * (1 << Math.min(n, 5))));
  }

  /** The sim's refusals of last tick's orders (`ctx.events`): an order of a doctrine command for one of this player's units puts the unit on the backoff. */
  private noteRefusals(tick: number): void {
    const ai = this.ai;
    const refused = new Set<ObjectId>();
    this.refusedNow = refused;
    for (const e of ai.ctx.events ?? []) {
      if (e.type !== 'commandRejected' || e.player !== ai.player || !DOCTRINE_COMMANDS.has(e.commandType)) continue;
      for (const id of e.objects) {
        if (!ai.tv.mineById.has(id) || refused.has(id)) continue;
        if (this.missions.has(id) || this.tow?.tinker === id) { refused.add(id); continue; } // a mission handles its own refusal (it picks another structure, or steps the tow)
        refused.add(id);
        this.pending.delete(id);
        this.refuse(id, tick);
      }
    }
    for (const id of this.justGiven) if (!refused.has(id)) this.refusedCount.delete(id); // an order the sim took: the count starts again
    this.justGiven.clear();
  }

  private eligible(src: ObjectView, tick: number): boolean {
    if (!isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) return false;
    if (this.pending.has(src.id) || (this.retryAt.get(src.id) ?? 0) > tick) return false;
    return !firedThisTick(this.ai).objects.has(src.id);
  }

  /** Gives an order for a source's power or component, and makes a unit that is in a team a pending one. */
  private give(src: ObjectView, cmd: Command, power: string | null, rejoin = true): void {
    // a unit a pass holds against team orders may be one whose pass keeps its own power (the Hush's pulse): the press passes the reservation and no team order is waiting to go back to
    const kept = cmd.type === 'specialPower' && this.passes.some((p) => p.holds(src.id)) && this.passes.every((p) => !p.holds(src.id) || p.keepsPowers?.(src.id) === true);
    const was = this.internal;
    if (kept) this.internal = true;
    try {
      this.ai.issue(cmd);
    } finally {
      this.internal = was;
    }
    this.justGiven.add(src.id);
    if (cmd.type === 'specialPower') markShot(this.ai, { source: src, command: cmd });
    else firedThisTick(this.ai).objects.add(src.id);
    if (!isUnit(src) || !rejoin || kept) return;
    const key = this.keyOf(src.id);
    if (key === null) return; // not in a team: nothing to go back to
    this.pending.set(src.id, { key, since: this.ai.tick, fired: power === null, power });
  }

  /** The other units a rule named in the same order (a crew sent at one structure): each is marked as ordered this tick and, in a team, waits to go back to its order, as `src` does. */
  private giveCrew(src: ObjectView, cmd: Command, power: string): void {
    if (cmd.type !== 'specialPower') return;
    for (const id of cmd.objects) {
      const u = this.ai.tv.mineById.get(id);
      if (id === src.id || u === undefined) continue;
      this.justGiven.add(id);
      firedThisTick(this.ai).objects.add(id);
      const key = isUnit(u) ? this.keyOf(id) : null;
      if (key !== null) this.pending.set(id, { key, since: this.ai.tick, fired: false, power });
    }
  }

  /** Every unit-hosted power whose rule is in `UNIT_RULES`, each source at its own offset in the interval. The powers are the AI's list (built once); only the sources due this tick are sorted. */
  private unitRules(tick: number): void {
    const ai = this.ai;
    for (const { def, rule } of unitPowersOf(ai)) {
      const due = ai.w.powers.modulesOf(ai.player, def.id).filter((s) => (s.object.id + tick) % SCAN_TICKS === 0).sort((a, b) => a.object.id - b.object.id);
      if (due.length === 0) continue;
      const free = (o: ObjectView): boolean => this.eligible(o, tick) && !silenceBlocksPower(o, def.id);
      for (const slot of due) {
        const src = slot.object;
        if (!free(src) || !slot.isReady()) continue;
        const cmd = rule(envOf(ai), ai, src, def, free);
        if (cmd === null) continue;
        this.give(src, cmd, def.id, !NO_REJOIN.has(tableKey(def.power)));
        this.giveCrew(src, cmd, def.id);
        // a press restarts the approach and the unpack, so a Breaker still running up is not pressed again for `THERMITE_HOLD_TICKS` (its reload starts at the plant)
        if (tableKey(def.power) === 'tankHunterTntAttack') this.retryAt.set(src.id, tick + THERMITE_HOLD_TICKS);
      }
    }
  }

  /**
   * Units with an enter button (the saboteur's and the hijacker's): an idle one whose hunt has a target in reach starts the hunt with that button. The unit's component then
   * takes the nearest valid target itself (CommandButtonHuntUpdate), so the rule only decides WHEN to hunt, which is the same test for every faction's enter button.
   */
  private teamRules(tick: number): void {
    const ai = this.ai;
    const due: ObjectView[] = [];
    for (const u of ai.tv.mine) if ((u.id + tick) % SCAN_TICKS === 0) due.push(u);
    due.sort((a, b) => a.id - b.id);
    for (const u of due) {
      if (!isUnit(u) || !this.eligible(u, tick)) continue;
      if (!hasComponent(u, 'commandButtonHunt') || (u.slots.ai !== undefined && !u.slots.ai.isIdle())) continue;
      const button = enterButtonOf(ai, u);
      if (button === null || button.kind === 'tap' || button.kind === 'latch') continue; // a Tap is chosen by the faction's effect (tapRules), not the nearest structure; a Tick's hunt is the latch pass's (latch.ts)
      const env = envOf(ai);
      const pool = button.kind === 'carBomb' ? env.hostile : env.foes;
      if (nearest(pool, u, REACH, (o) => !shieldHides(ai, o) && HUNT_TARGET[button.kind](env, o)) === null) continue;
      this.give(u, { type: 'commandButtonHunt', player: ai.player, objects: [u.id], button: button.id }, null);
    }
  }

  /**
   * The Shrike's trip to the Mesh (`meshReload`). A Shrike in the air with its first clip empty and no Mesh on it flies to the nearest joined own Mesh node (the sim reloads it a round every
   * few seconds there); with at least half the clip back it goes to its team's order again. A trip that has lasted `REFILL_MAX_TICKS`, or whose Shrike has died, is dropped. While it is on the trip
   * the Shrike takes no order of its team (`reserved`). No node: it stays where it is. No random draw; each source is looked at in its own slot of the scan interval.
   */
  private meshRefill(tick: number): void {
    const ai = this.ai;
    for (const id of [...this.refilling.keys()].sort((a, b) => a - b)) if (!ai.tv.mineById.has(id) || !isAlive(ai.tv.mineById.get(id) as ObjectView)) this.refilling.delete(id);
    const due: ObjectView[] = [];
    for (const u of ai.tv.mine) if ((u.id + tick) % SCAN_TICKS === 0) due.push(u);
    due.sort((a, b) => a.id - b.id);
    for (const u of due) {
      if (!isUnit(u) || !isAlive(u) || u.containedBy !== null || isDisabled(u)) continue;
      const mr = u.template.components.find((c) => c.type === 'meshReload')?.config as { condition?: string } | undefined;
      const w = u.slots.weapons as unknown as { ammoOf?(slot: string): { remaining: number; clipSize: number }; bonusConditions?(): readonly string[] } | undefined;
      if (mr?.condition === undefined || w?.ammoOf === undefined || u.layer !== 'air') continue;
      const { remaining, clipSize } = w.ammoOf('primary');
      if (!(clipSize > 0)) continue;
      const inMesh = w.bonusConditions?.().includes(mr.condition) === true;
      const since = this.refilling.get(u.id);
      if (since !== undefined) {
        if (remaining * 2 >= clipSize || tick - since > REFILL_MAX_TICKS) { this.refilling.delete(u.id); this.rejoin(u); continue; }
        if (!inMesh && u.slots.ai !== undefined && u.slots.ai.isIdle()) this.sendToMesh(u, mr.condition); // the move ended short of the Mesh: again
        continue;
      }
      if (remaining > 0 || inMesh) continue;
      if (this.sendToMesh(u, mr.condition)) {
        this.refilling.set(u.id, tick);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'meshRefill', source: u.id });
      }
    }
  }

  /**
   * The Mender's medevac (`medevac`, FI-6). A Mender in a team, with room, orders the nearest infantry of its own team that is under half of its health, not inside anything and within
   * `MEDEVAC_REACH`, to enter it. The next Recall scan then sees carried health under half and sends the rider home to the Muster Point. A rider takes no damage inside and is regenerated, so
   * loading healthy infantry would make Recall unreachable: this is the shape that gives it a meaning. The rider takes no order of its team on the way in (`reserved`); an entry that has lasted
   * `BOARD_MAX_TICKS`, or whose rider has died or is inside, is dropped. No random draw; each Mender is looked at in its own slot of the scan interval.
   */
  private medevac(tick: number): void {
    const ai = this.ai;
    for (const id of [...this.boarding.keys()].sort((a, b) => a - b)) {
      const r = ai.tv.mineById.get(id);
      const over = tick - (this.boarding.get(id) ?? 0) > BOARD_MAX_TICKS;
      if (r !== undefined && isAlive(r) && r.containedBy === null && !over) continue;
      this.boarding.delete(id);
      if (r !== undefined && isAlive(r) && r.containedBy !== null) ai.emit({ type: 'aiRule', player: ai.player, rule: 'medevacBoarded', source: id });
      if (r !== undefined && isAlive(r) && r.containedBy === null) this.rejoin(r);
    }
    const recalls = [...ai.w.content.specialPowers.values()].filter((d) => tableKey(d.power) === 'recall').map((d) => d.id).sort(cmp);
    if (recalls.length === 0) return;
    const menders = new Map<ObjectId, ObjectView>();
    for (const rid of recalls) for (const slot of ai.w.powers.modulesOf(ai.player, rid)) menders.set(slot.object.id, slot.object);
    for (const m of [...menders.values()].sort((a, b) => a.id - b.id)) {
      if ((m.id + tick) % SCAN_TICKS !== 0 || !isUnit(m) || !this.eligible(m, tick)) continue;
      const carrier = m.slots.contain;
      const key = this.keyOf(m.id);
      if (carrier === undefined || key === null) continue;
      let best: ObjectView | null = null;
      let bestD = Number.POSITIVE_INFINITY;
      for (const u of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
        if (u.id === m.id || !isUnit(u) || !isAlive(u) || !isInfantry(u) || u.containedBy !== null || this.boarding.has(u.id) || this.keyOf(u.id) !== key) continue;
        const h = healthShare(u);
        if (!(h.max > 0) || h.health * 2 >= h.max || !carrier.canContain(u as never)) continue;
        const d = dist2(u.pos, m.pos);
        if (d > MEDEVAC_REACH * MEDEVAC_REACH || d >= bestD) continue;
        best = u;
        bestD = d;
      }
      if (best === null) continue;
      this.boarding.set(best.id, tick);
      this.missionIssue({ type: 'enter', player: ai.player, objects: [best.id], target: m.id });
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'medevac', source: m.id });
    }
  }

  /** The own aura nodes of `condition` that are joined: no anchor, or a live own anchor within the node's reach (combat/aura.ts, `joined`), in id order. */
  private meshNodes(condition: string): ObjectView[] {
    const mine = [...this.ai.tv.mine].filter((o) => isAlive(o) && !isUnderConstruction(o)).sort((x, y) => x.id - y.id);
    const out: ObjectView[] = [];
    for (const o of mine) {
      const cfg = o.template.components.find((c) => c.type === 'aura' && (c.config as { condition?: string }).condition === condition)?.config as { anchor?: string; anchors?: readonly string[]; reach?: number; side?: string } | undefined;
      if (cfg === undefined || cfg.side === 'enemy') continue;
      const anchors = [...(cfg.anchor === undefined ? [] : [cfg.anchor]), ...(cfg.anchors ?? [])];
      if (anchors.length === 0 || mine.some((a) => anchors.includes(a.template.id) && near(a.pos, o.pos, cfg.reach ?? 0))) out.push(o);
    }
    return out;
  }

  /** Orders `u` to the nearest joined own node of the Mesh (the lower id on a tie); false when there is none. */
  private sendToMesh(u: ObjectView, condition: string): boolean {
    let best: { x: number; y: number } | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const n of this.meshNodes(condition)) {
      const d = dist2(n.pos, u.pos);
      if (d < bestD) { best = { x: n.pos.x, y: n.pos.y }; bestD = d; }
    }
    if (best === null) return false;
    this.walkTo(u, best);
    firedThisTick(this.ai).objects.add(u.id);
    return true;
  }

  // ---- Tap missions (taps.ts) -------------------------------------------------------------------------------------------------------------------------------

  /** An order a mission gives: it is the mission's own (the reservation lets it through) and not the team's order (`noteOrder`). */
  private missionIssue(cmd: Command): void {
    this.internal = true;
    this.rejoining = true;
    try {
      this.ai.issue(cmd);
    } finally {
      this.internal = false;
      this.rejoining = false;
    }
  }

  private walkTo(o: ObjectView, to: Vec2): void {
    this.missionIssue({ type: 'move', player: this.ai.player, objects: [o.id], to: { x: Math.round(to.x), y: Math.round(to.y) } });
  }

  /**
   * Tap missions, every tick: each open mission is advanced at its hacker's own offset (a refused entry at once); a free hacker with a Tap plans once in `PLAN_TICKS`, and starts a
   * mission when a structure has an approach outside every gun, while the player holds fewer than `limit` Taps (placed, plus missions open). No target: it stays where its team has it.
   */
  private tapMissions(tick: number): void {
    const ai = this.ai;
    // Both reads are cached per AI and tick; build them on the first mission that needs them. Orders are queued, so the world does not change during this update.
    const pic = (): Picture => pictureOf(ai, envOf(ai).foes);
    for (const id of [...this.missions.keys()].sort((a, b) => a - b)) {
      const m = this.missions.get(id) as Mission;
      const o = ai.tv.mineById.get(id);
      const t = o === undefined ? undefined : tapViewOf(o);
      if (o === undefined || t === undefined || t.building !== 0 || o.containedBy !== null) { this.missions.delete(id); continue; } // placed, dead, or taken away: the mission is over
      if (m.state === 'enter' && this.refusedNow.has(id)) { this.failTarget(o, m, tick, pic()); continue; }
      if ((id + tick) % CHECK_TICKS === 0) this.stepMission(o, m, tick, pic());
    }
    for (const [id, until] of [...this.targetCooldown]) if (until <= tick) this.targetCooldown.delete(id);
    const planning: ObjectView[] = [];
    for (const h of ai.tv.mine) if ((h.id + tick) % PLAN_TICKS === 0) planning.push(h);
    planning.sort((a, b) => a.id - b.id);
    for (const h of planning) {
      if (!isUnit(h) || this.missions.has(h.id) || isUnderConstruction(h) || h.containedBy !== null || isDisabled(h)) continue;
      const tap = tapViewOf(h);
      if (tap === undefined || tap.building !== 0) continue;
      if (placedTaps(ai).filter((x) => x.tapper === ai.player).length + this.missions.size >= tap.limit) { this.recallStray(h); continue; }
      const route = this.planFor(h, tap.effect, pic(), envOf(ai), [], 0);
      if (route === null) { this.recallStray(h); continue; }
      this.missions.set(h.id, { state: 'move', target: route.target, start: tick, since: tick, calm: tick, home: { x: Math.round(h.pos.x), y: Math.round(h.pos.y) }, path: route.path, approach: route.approach });
      this.walkTo(h, route.path[0] as Vec2);
    }
  }

  /**
   * A free hacker with no mission that stands idle far from every structure of its own (its tap target died or left it where a mission ended, and there is no structure to go for now) walks to
   * its nearest structure, so it is not left alone in the field. One within `STRAY_RADIUS` of a structure, or on its way, is left as it is.
   */
  private recallStray(h: ObjectView): void {
    if (this.reserved(h.id) || (h.slots.ai !== undefined && !h.slots.ai.isIdle())) return;
    let best: ObjectView | null = null;
    let bestD = Infinity;
    for (const s of this.ai.tv.mine) {
      if (!isStructure(s) || isUnderConstruction(s)) continue;
      const d = (s.pos.x - h.pos.x) * (s.pos.x - h.pos.x) + (s.pos.y - h.pos.y) * (s.pos.y - h.pos.y);
      if (d < bestD || (d === bestD && best !== null && s.id < best.id)) { best = s; bestD = d; }
    }
    if (best === null || bestD <= STRAY_RADIUS * STRAY_RADIUS) return;
    this.walkTo(h, best.pos);
  }

  /** The best structure and route for `h` now (structures other missions go for, or that failed lately, left out). `own`: the hacker's own current target, which stays open. */
  private planFor(h: ObjectView, effect: string, pic: Picture, env: Env, block: readonly Disc[], own: ObjectId): Route | null {
    const taken = new Set<ObjectId>([...this.targetCooldown.keys()]);
    for (const [id, m] of this.missions) if (id !== h.id && m.target !== own && m.target !== 0) taken.add(m.target);
    const detectors = env.foes.filter((o) => hasComponent(o, 'stealthDetector'));
    return planRoute(this.ai, h, pic, taken, block, (o, touches, inDetector, cost) => {
      const k = tapKey(effect, h, o, detectors);
      return k === null ? null : [touches ? 1 : 0, inDetector ? 1 : 0, k[0] as number, cost];
    });
  }

  private stepMission(o: ObjectView, m: Mission, tick: number, pic: Picture): void {
    const pos = o.pos;
    const idle = o.slots.ai === undefined || o.slots.ai.isIdle();
    if (m.state !== 'home' && tick - m.start > MISSION_TICKS) { this.goHome(o, m, tick); return; }
    switch (m.state) {
      case 'move': {
        const dets = detectorsNear(pic, pos);
        const covering = dets.filter((c) => inside(m.approach, c));
        const dash = closeTo(pos, m.approach, DASH_RANGE) || covering.some((c) => inside(pos, c));
        if (dash && (isDetected(o) || dets.length > 0) && !this.hiddenTarget(m)) { this.beginEnter(o, m, tick, pic); return; } // a target under a shield is waited for at the approach point (beginEnter)
        if (!dash) {
          const others = dets.filter((c) => !covering.includes(c));
          if (armedNear(pic, pos) && dets.length === 0) { this.freeze(o, m, tick); return; }
          const guns = gunsNear(pic, pos);
          if (guns.length > 0 || others.length > 0) { this.replan(o, m, tick, pic, [...guns, ...others]); return; }
        }
        while (m.path.length > 0 && closeTo(pos, m.path[0] as Vec2, ARRIVE_RANGE)) m.path.shift();
        if (m.path.length === 0) { m.state = 'settle'; m.since = tick; this.missionIssue({ type: 'stop', player: this.ai.player, objects: [o.id] }); return; }
        if (idle) this.walkTo(o, m.path[0] as Vec2);
        return;
      }
      case 'freeze': {
        if (isDetected(o)) { this.replan(o, m, tick, pic, [...gunsNear(pic, pos), ...detectorsNear(pic, pos)]); return; }
        if (armedNear(pic, pos)) m.calm = tick;
        else if (tick - m.calm >= LIMITS.FREEZE_CALM_TICKS) { this.replan(o, m, tick, pic, []); return; }
        if (tick - m.since >= LIMITS.FREEZE_MAX_TICKS) this.replan(o, m, tick, pic, []);
        return;
      }
      case 'settle': {
        const cloaked = hasStatus(o.status as unknown as BitWords, 'stealthed');
        if ((cloaked && !armedNear(pic, pos)) || tick - m.since >= LIMITS.SETTLE_MAX_TICKS) this.beginEnter(o, m, tick, pic);
        return;
      }
      case 'enter': {
        if (idle && tick - m.since > LIMITS.ENTER_IDLE_TICKS) this.failTarget(o, m, tick, pic); // outside and idle: the contact never happened
        return;
      }
      case 'home': {
        if (closeTo(pos, m.home, HOME_ARRIVE_RANGE) || tick - m.since >= LIMITS.HOME_MAX_TICKS) { this.missions.delete(o.id); this.rejoin(o); return; }
        // a hacker that stands where nothing can walk out (no ground route from its own spot, as the sim says) is carried home, as the base planner carries a dozer that cannot walk to its site
        if (idle && !this.ai.w.queries.reachable({ x: pos.x, y: pos.y }, m.home, ['ground'])) {
          this.missionIssue({ type: 'ai.teleport', player: this.ai.player, objects: [o.id], to: { x: m.home.x, y: m.home.y } });
          this.missions.delete(o.id);
          this.rejoin(o);
          return;
        }
        if (idle) this.walkTo(o, m.home);
        return;
      }
    }
  }

  /** Whether an enemy base shield hides the mission's target from this player now. */
  private hiddenTarget(m: Mission): boolean {
    const t = this.ai.w.get(m.target);
    return t !== undefined && shieldHides(this.ai, t);
  }

  private freeze(o: ObjectView, m: Mission, tick: number): void {
    m.state = 'freeze';
    m.since = tick;
    m.calm = tick;
    this.missionIssue({ type: 'stop', player: this.ai.player, objects: [o.id] });
  }

  /** Plans again from where the hacker stands, with `block` as walls; no route: it goes home. */
  private replan(o: ObjectView, m: Mission, tick: number, pic: Picture, block: readonly Disc[]): void {
    const tap = tapViewOf(o);
    const route = tap === undefined ? null : this.planFor(o, tap.effect, pic, envOf(this.ai), block, m.target);
    if (route === null) { this.goHome(o, m, tick); return; }
    m.state = 'move';
    m.since = tick;
    m.target = route.target;
    m.approach = route.approach;
    m.path = route.path;
    this.walkTo(o, route.path[0] as Vec2);
  }

  private goHome(o: ObjectView, m: Mission, tick: number): void {
    m.state = 'home';
    m.target = 0;
    m.path = [];
    m.since = tick;
    this.walkTo(o, m.home);
  }

  /** The last step: the sim's verdict once more, then the enter order. A refusal leaves the structure alone for a while and plans again. */
  private beginEnter(o: ObjectView, m: Mission, tick: number, pic: Picture): void {
    const target = this.ai.w.get(m.target);
    if (target === undefined || !isAlive(target) || this.ai.w.queries.enterVerdict(o, target, 'tap') !== null) { this.failTarget(o, m, tick, pic); return; }
    if (shieldHides(this.ai, target)) { // inside an enemy base shield and no hole yet: the sim refuses an order that names it, so the hacker keeps going in until its own look opens one
      if (tick - m.since >= LIMITS.SETTLE_MAX_TICKS * 2) this.failTarget(o, m, tick, pic);
      return;
    }
    m.state = 'enter';
    m.since = tick;
    this.missionIssue({ type: 'enterAndCollide', player: this.ai.player, objects: [o.id], target: m.target, kind: 'tap' });
  }

  private failTarget(o: ObjectView, m: Mission, tick: number, pic: Picture): void {
    if (m.target !== 0) this.targetCooldown.set(m.target, tick + TARGET_COOLDOWN_TICKS);
    this.replan(o, m, tick, pic, []);
  }

  /**
   * The flush (FI-5g G3, section 5 (c)), answering only a sign a person would have. A known Tap is an enemy Tap inside one of this player's structures that a detector marked, or
   * whose effect shows (a structure hacked by a Fray Tap, a Tap Cannon shell past its first period, power taken by a Null Directive Tap). An enemy hacker in view within
   * `ENEMY_HACKER_NEAR_BASE` of a structure is the other sign: it trains a hacker when none is spare, and sends none. Each known Tap gets the nearest spare
   * hacker. No random draw. Clearing a Tap needs no upgrade.
   */
  private flush(tick: number): void {
    const ai = this.ai;
    const hacker = hackerOf(ai);
    if (hacker === null) return;
    const known = this.knownTaps(tick);
    if (known.length === 0 && !this.enemyHackerNearBase()) return;
    const spare = (): ObjectView[] => ai.tv.mine.filter((h) => isUnit(h) && isAlive(h) && h.containedBy === null && !this.reserved(h.id) && tapViewOf(h)?.building === 0);
    if (spare().length === 0) this.trainHacker(hacker.template);
    for (const t of known) {
      const b = ai.w.get(t.building);
      if (b === undefined || [...this.flushes.values()].some((m) => m.target === b.id)) continue;
      let best: ObjectView | null = null;
      for (const h of spare()) if (best === null || dist2(h.pos, b.pos) < dist2(best.pos, b.pos)) best = h;
      if (best === null) break;
      this.startFlush(best, b, t.flushRange, tick);
    }
  }

  /** The enemy Taps inside this player's live structures that the player can know of now, by id of the structure. */
  private knownTaps(tick: number): TapView[] {
    const ai = this.ai;
    const out: TapView[] = [];
    for (const t of placedTaps(ai)) {
      if (t.tapper === ai.player || ai.w.relationship(ai.player, t.tapper) !== 'enemies') continue;
      const b = ai.w.get(t.building);
      if (b === undefined || b.owner !== ai.player) continue;
      const shown = t.effect === 'disable' ? ((b.disabled[0] ?? 0) & (1 << disabledBit('hacked'))) !== 0 : t.effect === 'shell' ? tick >= t.since + t.periodTicks : t.effect === 'power' ? t.held > 0 : false;
      if (t.marked || shown) out.push(t);
    }
    return out.sort((a, b) => a.building - b.building);
  }

  /** An enemy hacker the player can see (`perceives`) within `ENEMY_HACKER_NEAR_BASE` of one of its own finished structures. */
  private enemyHackerNearBase(): boolean {
    const ai = this.ai;
    const base = ai.tv.mine.filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o));
    if (base.length === 0) return false;
    return envOf(ai).foes.some((e) => isUnit(e) && tapViewOf(e) !== undefined && perceives(e) && base.some((s) => near(s.pos, e.pos, ENEMY_HACKER_NEAR_BASE)));
  }

  /** One hacker of the faction, when the player has none spare: the first finished producer that can make it now, when it is idle (one at a time; a busy factory is not asked). */
  private trainHacker(template: TemplateDef): void {
    const ai = this.ai;
    const f = ai.econ.findFactory(template.id, false);
    if (f === null || ai.w.queries.canMakeUnit(f, template) !== null || ai.base.holdsBack(template, template.cost.money)) return; // not while the credits are saved for a lost structure
    const budget = lossBudgetOf(ai, template);
    if (budget !== null && !budget.hasRoom()) return; // the home team's loss budget is spent: a hacker bought here is the team's to lose (an extra one was the leak that built 6 to 35 a side)
    budget?.spend();
    ai.issue({ type: 'train', player: ai.player, objects: [f.id], template: template.id, gather: false });
  }

  private startFlush(h: ObjectView, b: ObjectView, flushRange: number, tick: number): void {
    this.flushes.set(h.id, { state: 'move', target: b.id, start: tick, since: tick, home: { x: Math.round(h.pos.x), y: Math.round(h.pos.y) } });
    this.walkTo(h, flushPointOf(b, h.pos, flushRange));
  }

  /** Every flush mission, every `CHECK_TICKS` at the hacker's own offset: the walk to the flush point, the hold there, then home. */
  private flushMissions(tick: number): void {
    const ai = this.ai;
    if (this.flushes.size === 0) return;
    const taps = placedTaps(ai);
    for (const id of [...this.flushes.keys()].sort((a, b) => a - b)) {
      const m = this.flushes.get(id) as FlushMission;
      const o = ai.tv.mineById.get(id);
      if (o === undefined || !isAlive(o) || tapViewOf(o)?.building !== 0) { this.flushes.delete(id); continue; } // dead, or in a Tap of its own: not a flush's business
      if ((id + tick) % CHECK_TICKS === 0) this.stepFlush(o, m, tick, taps);
    }
  }

  private stepFlush(o: ObjectView, m: FlushMission, tick: number, taps: readonly TapView[]): void {
    const ai = this.ai;
    const idle = o.slots.ai === undefined || o.slots.ai.isIdle();
    const b = ai.w.get(m.target);
    const live = b !== undefined && isAlive(b) && b.owner === ai.player && taps.some((t) => t.building === b.id && t.tapper !== ai.player);
    switch (m.state) {
      case 'move': {
        if (b === undefined || !live || tick - m.start > FLUSH_MAX_TICKS) { this.flushHome(o, m, tick); return; }
        const range = tapViewOf(o)?.flushRange ?? 0;
        if (near(o.pos, b.pos, boundingRadius(b) + range - 10)) { m.state = 'hold'; m.since = tick; this.missionIssue({ type: 'stop', player: ai.player, objects: [o.id] }); return; }
        if (idle) this.walkTo(o, flushPointOf(b, o.pos, range));
        return;
      }
      case 'hold': {
        if (!live || tick - m.since >= FLUSH_HOLD_TICKS) this.flushHome(o, m, tick);
        return;
      }
      case 'home': {
        if (closeTo(o.pos, m.home, HOME_ARRIVE_RANGE) || tick - m.since >= LIMITS.HOME_MAX_TICKS) { this.flushes.delete(o.id); this.rejoin(o); return; }
        if (idle) this.walkTo(o, m.home);
        return;
      }
    }
  }

  private flushHome(o: ObjectView, m: FlushMission, tick: number): void {
    m.state = 'home';
    m.since = tick;
    m.target = 0;
    this.walkTo(o, m.home);
  }

  // ---- the Fray wreck wall (tow.ts, FI-5g G4) ---------------------------------------------------------------------------------------------------------------------

  /**
   * The wall's line for the pair of headquarters: this player's (the lowest id) and the nearest enemy one. Kept while the pair stands; a new pair lays a new line. Null: no pair.
   */
  private wallLine(): WallLine | null {
    const ai = this.ai;
    const hq = ai.tv.mine.filter((o) => isCommandCenterTemplate(o.template) && isStructure(o) && isAlive(o) && !isUnderConstruction(o))[0];
    if (hq === undefined) return null;
    const foes = envOf(ai).foes.filter((o) => isCommandCenterTemplate(o.template) && isStructure(o) && isAlive(o) && !isUnderConstruction(o));
    const foe = nearest(foes, hq, Number.POSITIVE_INFINITY, () => true);
    if (foe === null) return null;
    if (this.line !== null && this.line.own === hq.id && this.line.enemy === foe.id) return this.line;
    const dx = foe.pos.x - hq.pos.x;
    const dy = foe.pos.y - hq.pos.y;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len === 0) return null;
    const u = { x: dx / len, y: dy / len };
    let largest = 0;
    for (const s of ai.tv.mine) if (isStructure(s) && isAlive(s) && !isUnderConstruction(s)) largest = Math.max(largest, boundingRadius(s));
    const c = along(hq.pos, u, largest + TOW_HQ_OFFSET);
    this.line = { own: hq.id, enemy: foe.id, c, u, p: { x: -u.y, y: u.x }, edge: { left: TOW_GATE / 2, right: TOW_GATE / 2 }, count: { left: 0, right: 0 } };
    return this.line;
  }

  /**
   * The wrecks the Fray wall holds, for the salvage pass (salvage.ts), which reads them and never writes them: the wreck on the wall's open tow, and each wreck this player's
   * Tinkers set down (`setDownBy`, the mark a wall piece carries). Computed on demand, so nothing is saved or hashed.
   */
  wallClaims(): ReadonlySet<ObjectId> {
    const out = new Set<ObjectId>();
    if (this.tow !== null) out.add(this.tow.wreck);
    for (const w of this.ai.w.objects()) {
      const b = wreckBodyOf(w);
      if (b !== undefined && isAlive(w) && b.setDownBy === this.ai.player && b.towedBy === 0) out.add(w.id);
    }
    return out;
  }

  /**
   * The wall (section (d)): with the Defensive grant and two Tinkers, an idle Tinker takes the nearest wreck within `TOW_WRECK_RANGE` of the headquarters (with `TOW_MIN_LIFE_TICKS` of
   * life left, not set down by this player's own Tinkers) to the next slot of the line. One tow at a time. Checked in the SCAN block.
   */
  private towRule(tick: number): void {
    const ai = this.ai;
    if (this.tow !== null) return;
    // Only the mode-gated tow (the Tinker's) builds the wall; the Bandit's tow has no `requiresUpgrade` and is run by the salvage pass (salvage.ts).
    const tinkers = ai.tv.mine.filter((u) => isUnit(u) && isAlive(u) && hasComponent(u, 'wreckTow') && towCfgOf(u)?.requiresUpgrade !== undefined).sort((a, b) => a.id - b.id);
    if (tinkers.length < 2) return;
    const granted = tinkers.some((u) => {
      const need = towCfgOf(u)?.requiresUpgrade;
      return need !== undefined && ai.w.players[ai.player]?.upgrades.has(need) === true;
    });
    if (!granted) return;
    const ready = tinkers.filter((u) => u.containedBy === null && this.eligible(u, tick) && !this.reserved(u.id) && (u.slots.ai === undefined || u.slots.ai.isIdle()));
    if (ready.length === 0) return;
    const line = this.wallLine();
    if (line === null) return;
    const side = wingFor(line);
    const own = ai.w.get(line.own);
    if (side === null || own === undefined) return;
    const free = [...ai.w.objects()].sort((a, b) => a.id - b.id).filter((w) => {
      const body = wreckBodyOf(w);
      return body !== undefined && isAlive(w) && body.towedBy === 0 && body.setDownBy === 0 && body.expireTick - tick >= TOW_MIN_LIFE_TICKS;
    });
    const wreck = nearest(free, own, TOW_WRECK_RANGE, () => true);
    if (wreck === null) return;
    const tinker = nearest(ready, wreck, Number.POSITIVE_INFINITY, () => true);
    const cfg = tinker === null ? undefined : towCfgOf(tinker);
    if (tinker === null || cfg === undefined) return;
    const half = halfAcross(wreck.geometry);
    const ahead = boundingCircleRadius(tinker.geometry) + boundingCircleRadius(wreck.geometry) + cfg.gap;
    const slot = slotOf(line, side, half);
    this.tow = {
      tinker: tinker.id, wreck: wreck.id, state: 'fetch', phase: 'approach', dropping: false, side, tries: 0, switched: false, since: tick, start: tick,
      half, ahead, approach: along(slot, line.u, -TOW_BACK), spot: along(slot, line.u, ahead),
    };
    this.missionIssue({ type: 'towWreck', player: ai.player, objects: [tinker.id], target: wreck.id });
  }

  /**
   * The tow, every tick: a refusal is read the tick it comes (the sim's events are one tick old by the next update); the rest is looked at every `CHECK_TICKS` at the Tinker's own offset.
   * A wreck the sim took from the Tinker (it died, boarded something, rotted or broke) ends the tow with no slot taken.
   */
  private towMissions(tick: number): void {
    const ai = this.ai;
    const t = this.tow;
    if (t === null) return;
    const line = this.line;
    const tinker = ai.tv.mineById.get(t.tinker);
    const wreck = ai.w.get(t.wreck);
    const body = wreck === undefined ? undefined : wreckBodyOf(wreck);
    if (tinker === undefined || !isAlive(tinker) || line === null || wreck === undefined || body === undefined || !isAlive(wreck)) {
      this.tow = null;
      if (tinker !== undefined && isAlive(tinker)) this.rejoin(tinker);
      return;
    }
    const refused = this.refusedNow.has(t.tinker);
    if (t.state === 'fetch') {
      if (body.towedBy === t.tinker) this.towHitched(t, tick);
      else if (refused || body.towedBy !== 0 || tick - t.since > TOW_FETCH_TICKS) this.towAbandon(tinker, line);
      return;
    }
    if (body.towedBy !== t.tinker) {
      if (t.state === 'place' && body.towedBy === 0) this.towLanded(t, line, tinker);
      else { this.tow = null; this.rejoin(tinker); }
      return;
    }
    if (t.state === 'place' && refused) { this.towRefused(t, line, tick); return; }
    if ((t.tinker + tick) % CHECK_TICKS !== 0) return;
    if (t.state === 'carry') this.towDrive(t, tinker, tick);
  }

  /** The Tinker has the wreck on its hitch: it drives to the approach point. */
  private towHitched(t: TowMission, tick: number): void {
    t.state = 'carry';
    t.phase = 'approach';
    t.since = tick;
    this.towMove(t, t.approach);
  }

  /** The Tinker did not hitch its wreck (refused, taken, or too slow): the tow ends and the Tinker goes home, which also drops its walk to the wreck. */
  private towAbandon(tinker: ObjectView, line: WallLine): void {
    this.tow = null;
    const home = this.ai.w.get(line.own)?.pos ?? tinker.pos;
    this.missionIssue({ type: 'move', player: this.ai.player, objects: [tinker.id], to: { x: Math.round(home.x), y: Math.round(home.y) } });
  }

  /** The wreck is down: a wall piece on its slot (counted, and the wing's edge moves out), unless it was let go where it hangs. */
  private towLanded(t: TowMission, line: WallLine, tinker: ObjectView): void {
    if (!t.dropping) {
      const key = t.side === 1 ? 'right' : 'left';
      line.count[key] += 1;
      line.edge[key] = edgeAfter(line, t.side, t.half);
    }
    this.tow = null;
    this.rejoin(tinker);
  }

  /** The Tinker drives to the approach point, then along the axis to the drop point, and releases the wreck there. */
  private towDrive(t: TowMission, tinker: ObjectView, tick: number): void {
    if (!t.dropping && tick - t.start > TOW_MAX_TICKS) {
      // it cannot reach its slot: the wreck is let go where it hangs
      t.dropping = true;
      t.tries = 0;
      t.phase = 'drive';
      t.spot = { x: tinker.pos.x, y: tinker.pos.y };
    }
    const idle = tinker.slots.ai === undefined || tinker.slots.ai.isIdle();
    if (t.phase === 'approach') {
      if (!near(tinker.pos, t.approach, TOW_ARRIVE)) { if (idle) this.towMove(t, t.approach); return; }
      t.phase = 'drive';
    }
    if (near(tinker.pos, t.spot, TOW_SPOT_ARRIVE)) { this.towPlace(t, tick); return; }
    if (idle) this.towMove(t, t.spot);
  }

  /** The release order, at the drop point. */
  private towPlace(t: TowMission, tick: number): void {
    t.state = 'place';
    t.since = tick;
    this.missionIssue({ type: 'releaseWreck', player: this.ai.player, objects: [t.tinker] });
  }

  /**
   * A refused release (`illegalLocation`): the Tinker is driven `TOW_STEP` further along the axis, `TOW_TRIES` times, then the other wing is tried; with both wings refused the
   * wreck is let go where it hangs, stepping on each refusal until it goes down (or rots).
   */
  private towRefused(t: TowMission, line: WallLine, tick: number): void {
    const u = line.u;
    t.state = 'carry';
    t.since = tick;
    if (!t.dropping) {
      t.tries += 1;
      const other: 1 | -1 = t.side === 1 ? -1 : 1;
      if (t.tries < TOW_TRIES) {
        t.spot = along(t.spot, u, TOW_STEP);
      } else if (!t.switched && wingOpenOn(line, other)) {
        const slot = slotOf(line, other, t.half);
        t.side = other;
        t.switched = true;
        t.tries = 0;
        t.approach = along(slot, u, -TOW_BACK);
        t.spot = along(slot, u, t.ahead);
        t.phase = 'approach';
        this.towMove(t, t.approach);
        return;
      } else {
        t.dropping = true;
        t.tries = 0;
        t.spot = along(t.spot, u, TOW_STEP);
      }
    } else {
      t.spot = along(t.spot, u, TOW_STEP);
    }
    t.phase = 'drive';
    this.towMove(t, t.spot);
  }

  private towMove(t: TowMission, to: Vec2): void {
    this.missionIssue({ type: 'move', player: this.ai.player, objects: [t.tinker], to: { x: Math.round(to.x), y: Math.round(to.y) } });
  }

  /** The engine's plans for the powers they already decide, once per interval. Each may give several orders, one per ready module. */
  private globalPlans(): void {
    const ai = this.ai;
    const powers = [...ai.w.content.specialPowers.values()].filter((d) => globalPlanOf(d.power) !== undefined).sort((a, b) => cmp(a.id, b.id));
    for (const def of powers) {
      const plan = globalPlanOf(def.power) as GlobalPlan;
      for (let n = 0; n < MAX_SHOTS; n++) {
        const shot = plan(ai, def.id);
        if (shot === null) break;
        this.give(shot.source, shot.command, def.id);
      }
    }
  }

  /** Power plants: overcharge on while the AI is short of power, off once it would not be short without it. */
  private overcharge(tick: number): void {
    const ai = this.ai;
    const p = ai.w.players[ai.player];
    if (p === undefined) return;
    for (const o of [...ai.tv.mine].sort((a, b) => a.id - b.id)) {
      if ((o.id + tick) % SCAN_TICKS !== 0 || !hasComponent(o, 'overcharge') || isUnderConstruction(o)) continue;
      const active = (o.components.find((c) => c.type === 'overcharge') as unknown as { active?: boolean } | undefined)?.active === true;
      const body = o.slots.body;
      const healthy = body !== undefined && body.maxHealth > 0 && body.health >= body.maxHealth * OVERCHARGE_MIN_HEALTH;
      const bonus = o.template.energy.bonus;
      if (!active && healthy && p.energyConsumption > p.energyProduction) ai.issue({ type: 'toggleOvercharge', player: ai.player, objects: [o.id] });
      else if (active && p.energyProduction - bonus >= p.energyConsumption) ai.issue({ type: 'toggleOvercharge', player: ai.player, objects: [o.id] });
    }
  }

  /** A unit that fired waits until its power has gone (or, for a component order, until the unit is idle), then goes back to its team's current order. */
  private settle(tick: number): void {
    const ai = this.ai;
    for (const id of [...this.pending.keys()].sort((a, b) => a - b)) {
      const p = this.pending.get(id) as Pending;
      const o = ai.tv.mineById.get(id);
      if (o === undefined) { this.pending.delete(id); continue; }
      if (!p.fired) {
        const slot = p.power === null ? undefined : [...ai.w.powers.modulesOf(ai.player, p.power)].find((s) => s.object.id === id);
        if (slot === undefined || !slot.isReady()) { this.fire(id, p); continue; }
        // The power is still ready: the unit may be walking to its target (the power goes off on arrival). Refused only once the unit has stopped without firing, or after REJOIN_TICKS.
        const stopped = o.slots.ai === undefined || o.slots.ai.isIdle();
        if ((stopped && tick - p.since > REFUSED_TICKS) || tick - p.since > REJOIN_TICKS) { this.pending.delete(id); this.refuse(id, tick); }
        continue;
      }
      const idle = o.slots.ai === undefined || o.slots.ai.isIdle();
      if ((o.containedBy === null && idle && tick - p.since >= REFUSED_TICKS) || tick - p.since > REJOIN_TICKS) this.rejoin(o);
    }
  }

  /** The power has gone off: the unit is no longer waiting for it. */
  private fire(id: ObjectId, p: Pending): void {
    this.pending.set(id, { ...p, fired: true });
  }

  /** Gives the unit its team's current order (the team it is in now), as a fresh order for this unit alone. */
  private rejoin(o: ObjectView): void {
    const key = this.keyOf(o.id);
    this.pending.delete(o.id);
    const order = key === null ? undefined : this.orders.get(key);
    if (order === undefined || !('objects' in order)) return;
    // an order on an object (`enter`, `attackObject`) whose target is gone is over: the sim would refuse it `invalidTarget` (the Null Directive's Mites told to go back into a Core that has been destroyed)
    if ('target' in order && typeof order.target === 'number') {
      const target = this.ai.w.get(order.target);
      if (target === undefined || hasStatus(target.status, 'destroyed')) { this.orders.delete(key!); return; }
    }
    this.rejoining = true;
    try {
      this.ai.issue({ ...order, objects: [o.id] } as Command);
    } finally {
      this.rejoining = false;
    }
  }

  /** Drops the remembered orders of teams that no longer exist. */
  private forgetDeadTeams(): void {
    const live = new Set(this.ai.teams.instances.map((t) => `${t.proto}.${t.id}`));
    for (const k of [...this.orders.keys()]) if (!live.has(k)) this.orders.delete(k);
  }

  writeHash(h: HashWriter): void {
    h.u32(this.orders.size);
    for (const k of [...this.orders.keys()].sort(cmp)) {
      h.str(k);
      h.str(JSON.stringify(this.orders.get(k)));
    }
    h.u32(this.pending.size);
    for (const id of [...this.pending.keys()].sort((a, b) => a - b)) {
      const p = this.pending.get(id) as Pending;
      h.i32(id);
      h.str(p.key);
      h.i32(p.since);
      h.u8(p.fired ? 1 : 0);
      h.str(p.power ?? '');
    }
    h.u32(this.retryAt.size);
    for (const id of [...this.retryAt.keys()].sort((a, b) => a - b)) {
      h.i32(id);
      h.i32(this.retryAt.get(id) ?? 0);
    }
    if (this.refusedCount.size > 0) {
      h.u32(this.refusedCount.size);
      for (const id of [...this.refusedCount.keys()].sort((a, b) => a - b)) { h.i32(id); h.i32(this.refusedCount.get(id) ?? 0); }
    }
    if (this.refilling.size > 0) {
      h.u32(this.refilling.size);
      for (const id of [...this.refilling.keys()].sort((a, b) => a - b)) { h.i32(id); h.i32(this.refilling.get(id) ?? 0); }
    }
    if (this.boarding.size > 0) {
      h.u32(this.boarding.size);
      for (const id of [...this.boarding.keys()].sort((a, b) => a - b)) { h.i32(id); h.i32(this.boarding.get(id) ?? 0); }
    }
    if (this.justGiven.size > 0) {
      h.u32(this.justGiven.size);
      for (const id of [...this.justGiven].sort((a, b) => a - b)) h.i32(id);
    }
    // written only while a Tap mission is open (or a target is on cooldown), so a game without one hashes as it did before the missions
    if (this.missions.size > 0) {
      h.u32(this.missions.size);
      for (const id of [...this.missions.keys()].sort((a, b) => a - b)) {
        const m = this.missions.get(id) as Mission;
        h.i32(id);
        h.str(m.state);
        h.i32(m.target);
        h.i32(m.start);
        h.i32(m.since);
        h.i32(m.calm);
        h.i32(Math.round(m.home.x)); h.i32(Math.round(m.home.y));
        h.i32(Math.round(m.approach.x)); h.i32(Math.round(m.approach.y));
        h.u32(m.path.length);
        for (const p of m.path) { h.i32(Math.round(p.x)); h.i32(Math.round(p.y)); }
      }
    }
    if (this.targetCooldown.size > 0) {
      h.u32(this.targetCooldown.size);
      for (const id of [...this.targetCooldown.keys()].sort((a, b) => a - b)) { h.i32(id); h.i32(this.targetCooldown.get(id) ?? 0); }
    }
    // written only while a flush mission is open, so a game without one hashes as it did before the flush missions
    if (this.flushes.size > 0) {
      h.u32(this.flushes.size);
      for (const id of [...this.flushes.keys()].sort((a, b) => a - b)) {
        const m = this.flushes.get(id) as FlushMission;
        h.i32(id);
        h.str(m.state);
        h.i32(m.target);
        h.i32(m.start);
        h.i32(m.since);
        h.i32(Math.round(m.home.x)); h.i32(Math.round(m.home.y));
      }
    }
    // written only while the Fray wall's line is laid, and while a tow is open
    if (this.line !== null) {
      const l = this.line;
      h.i32(l.own); h.i32(l.enemy);
      h.f64(l.c.x); h.f64(l.c.y); h.f64(l.u.x); h.f64(l.u.y); h.f64(l.p.x); h.f64(l.p.y);
      h.f64(l.edge.left); h.f64(l.edge.right); h.i32(l.count.left); h.i32(l.count.right);
    }
    if (this.tow !== null) {
      const t = this.tow;
      h.i32(t.tinker); h.i32(t.wreck); h.str(t.state); h.str(t.phase); h.u8(t.dropping ? 1 : 0); h.i32(t.side); h.i32(t.tries); h.u8(t.switched ? 1 : 0);
      h.i32(t.since); h.i32(t.start); h.f64(t.half); h.f64(t.ahead); h.f64(t.approach.x); h.f64(t.approach.y); h.f64(t.spot.x); h.f64(t.spot.y);
    }
    // the doctrine passes (passes.ts), in list order: none on the list at A0, so nothing is written
    for (const p of this.passes) p.writeHash(h);
  }
}

// Save/load: the registry's state is plain data and is saved with the doctrine (doctrine/index.ts).
persistClasses(Abilities);
