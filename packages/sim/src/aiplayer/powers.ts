// The skirmish AI's special powers (Milestone 6b WP-D, decisions M6b-S1, M6-D2): the condition "any module of this power is ready" (`ScriptConditions::
// evaluateSkirmishSpecialPowerIsReady`) and the action "fire it where the enemy's worth is greatest" (`ScriptActions::doSkirmishFireSpecialPowerAtMostCost`), plus the
// small world conditions that go with them (tech buildings in range, unowned faction units, a named unit's health, a named object alive). Everything the AI does here is a
// `specialPower` command at the position `superweapon.ts` chose; the module itself is never touched.
//
// Deviations: EA caches a power's "next check" frame in the condition's parameter (ready modules found earlier than that are missed for up to ten seconds) and a tech building
// answer in the condition for good; the port evaluates every time. A sneak attack's position is not moved to a legal construction spot (the GLA is outside the roster).

import type { AiArg, Command, ObjectView, PowerSlot, SpecialPowerDef } from '../contracts';
import { disabledBit } from '@threat-command/packs/sim';
import { compare, cmpAndNumber, firstArea, firstBool, firstPlayer, nthNumber, nthString } from './args';
import { isAlive, isHarvesterTemplate, isPowerTemplate, isStructure, isUnderConstruction, isUnit } from './objects';
import type { AiPlayer } from './player';
import { computeSuperweaponTarget } from './superweapon';
import { areaPolygon, objectsOfPlayer, polygonCenter, resolvePlayerToken } from './world';

const UNMANNED = 1 << disabledBit('unmanned');
const DISABLED_ANY = (o: ObjectView): boolean => (o.disabled[0] ?? 0) !== 0 || (o.disabled[1] ?? 0) !== 0;

/** The power a script names: its ruleset id (the importer resolves the plan's names to ids when it compiles the plan). */
function powerOf(ai: AiPlayer, args: readonly AiArg[]): SpecialPowerDef | undefined {
  const name = nthString(args, 0);
  if (name === undefined) return undefined;
  return ai.w.content.specialPowers.get(name);
}

/**
 * The team members of the player in EA's walk order: the default team first, then every team instance. In EA every object is on a team, structures on the default one; the
 * port's `defaultMembers()` holds units only, so the structures (where the modules of the superweapons live) are added here.
 */
function teamLists(ai: AiPlayer): ObjectView[][] {
  const loose = ai.tv.mine.filter((o) => ai.teams.teamOf(o.id) === null);
  return [loose, ...ai.teams.instances.map((t) => ai.teams.membersOf(t))];
}

function slotsByObject(ai: AiPlayer, power: SpecialPowerDef): Map<number, PowerSlot> {
  return new Map(ai.w.powers.modulesOf(ai.player, power.id).map((s) => [s.object.id, s]));
}

/** `evaluateSkirmishSpecialPowerIsReady`: some finished, enabled object of the player has the power and its module is ready. */
export function specialPowerReady(ai: AiPlayer, args: readonly AiArg[]): boolean {
  const power = powerOf(ai, args);
  if (power === undefined) return false;
  const player = resolvePlayerToken(ai, firstPlayer(args));
  if (player !== ai.player) return false; // a script can only name the AI itself; another player's modules are not the AI's to ask about
  // `SpecialPowerStore::canUseSpecialPower`: the player must own the science the power requires
  if (power.requiredScience !== null && ai.w.players[ai.player]?.sciences.has(power.requiredScience) !== true) return false;
  const slots = slotsByObject(ai, power);
  for (const members of teamLists(ai)) {
    for (const o of members) {
      if (isUnderConstruction(o) || DISABLED_ANY(o)) continue; // "can't fire if under construction or disabled"
      const slot = slots.get(o.id);
      if (slot === undefined) continue;
      if (slot.isReady()) return true;
    }
  }
  return false;
}

/** A power order a plan chose: the object that fires it and the ordinary `specialPower` command. The plans return one; the `fire*` actions and the doctrine give it. */
export interface Shot {
  readonly source: ObjectView;
  readonly command: Extract<Command, { type: 'specialPower' }>;
}

/** Objects a power was ordered from this tick: a command is applied after the update, so the module still reads ready until then (EA's reads the changed module at once). */
// persist: transient - what an AI fired during the current tick (reset when the tick changes)
const firedAt = new WeakMap<AiPlayer, { tick: number; objects: Set<number>; shared: Set<string> }>();
export function firedThisTick(ai: AiPlayer): { objects: Set<number>; shared: Set<string> } {
  let s = firedAt.get(ai);
  if (s === undefined || s.tick !== ai.tick) {
    s = { tick: ai.tick, objects: new Set(), shared: new Set() };
    firedAt.set(ai, s);
  }
  return s;
}

/** Records a shot as fired this tick, so no other order of this tick picks the same module (a shared-synced power counts for every module). */
export function markShot(ai: AiPlayer, shot: Shot): void {
  const fired = firedThisTick(ai);
  fired.objects.add(shot.source.id);
  const power = ai.w.content.specialPowers.get(shot.command.power);
  if (power?.sharedSynced) fired.shared.add(power.id);
}

/**
 * `doSkirmishFireSpecialPowerAtMostCost`: for each team instance, the first member whose module of the power is ready gets a target (radius: the power's targeting radius, at
 * least 50) and fires; one shot per team instance.
 *
 * Engine extension (2050 plans): a `true` argument fires only at a spot worth something. EA's search answers a spot even when nothing of the enemy's is in reach of any sample
 * (an enemy with no structure left: the whole map is scanned and the first sample, a map corner, wins at 0), and the power is spent on it. A stock script has no boolean here.
 */
export function fireAtMostCost(ai: AiPlayer, args: readonly AiArg[]): void {
  const enemy = ai.enemy.current();
  if (enemy === null) return;
  const power = powerOf(ai, args);
  if (power === undefined) return;
  const radius = power.radiusCursorRadius > 50 ? power.radiusCursorRadius : 50;
  const who = resolvePlayerToken(ai, firstPlayer(args));
  if (who !== ai.player) return;
  const worthOnly = firstBool(args) === true;
  const slots = slotsByObject(ai, power);
  const fired = firedThisTick(ai);
  for (const members of teamLists(ai)) {
    for (const o of members) {
      const slot = slots.get(o.id);
      if (slot === undefined || !slot.isReady()) continue;
      if (fired.objects.has(o.id) || (power.sharedSynced && fired.shared.has(power.id))) continue;
      const target = computeSuperweaponTarget(ai, power, enemy, radius);
      if (target.found && target.pos.x * target.pos.x + target.pos.y * target.pos.y > 0 && (!worthOnly || target.value > 0)) {
        ai.issue({ type: 'specialPower', player: ai.player, objects: [o.id], power: power.id, pos: { x: target.pos.x, y: target.pos.y } });
        fired.objects.add(o.id);
        if (power.sharedSynced) fired.shared.add(power.id);
      }
      break; // one module per team instance
    }
  }
}

/** How `skirmishFireSpecialPowerAtOwn` values its own objects: `damaged`, the build cost times the share of health lost; `fighting`, the build cost of a unit in an engagement. */
export type OwnTargetMode = 'damaged' | 'fighting';

/** The worth of one own object to a power fired in `mode`; 0 when it is not a candidate. */
function ownWorth(ai: AiPlayer, o: ObjectView, mode: OwnTargetMode): number {
  const cost = ai.w.queries.calcCostToBuild(ai.player, o.template);
  if (mode === 'fighting') {
    // the port never sets STATUS_IS_ATTACKING; the unit's AI says whether it is in an engagement (an attack, attack-move, guard or hunt)
    const ai2 = o.slots.ai;
    const victim = ai2?.engagedVictim !== undefined ? ai2.engagedVictim() : (ai2?.currentVictim?.() ?? null);
    return victim !== null ? cost : 0;
  }
  const body = o.slots.body;
  if (body === undefined || !(body.maxHealth > 0) || !(body.health < body.maxHealth)) return 0;
  return cost * (1 - body.health / body.maxHealth);
}

/**
 * Engine extension (2050 plans; EA has no AI action that aims a power at its own side): `skirmishFireSpecialPowerAtOwn <power> <mode> [kind] [minimum worth]` fires a buff (a
 * repair field, a rate-of-fire field) where the AI's own objects gain most. The candidates are the AI's finished, uncontained units (or its objects of `kind`, e.g. `vehicle` or
 * `structure`) with a worth under `mode` (`OwnTargetMode`); each candidate's position is a spot, a spot's worth is the summed worth of the candidates within the power's targeting
 * radius (at least 50), and the best spot (the first in the AI's object order on a tie) is fired at when its worth is at least the minimum (default: above 0). One shot per call,
 * from the first ready module in EA's team walk order. No random draw.
 */
export function fireAtOwn(ai: AiPlayer, args: readonly AiArg[]): void {
  const shot = planAtOwn(ai, args);
  if (shot === null) return;
  ai.issue(shot.command);
  markShot(ai, shot);
}

/** The shot `fireAtOwn` gives, or null. Reads only; orders nothing. */
export function planAtOwn(ai: AiPlayer, args: readonly AiArg[]): Shot | null {
  const power = powerOf(ai, args);
  const mode = nthString(args, 1);
  if (power === undefined || (mode !== 'damaged' && mode !== 'fighting')) return null;
  const kind = nthString(args, 2);
  const minimum = nthNumber(args, 0);
  const radius = power.radiusCursorRadius > 50 ? power.radiusCursorRadius : 50;
  const slots = slotsByObject(ai, power);
  const fired = firedThisTick(ai);
  let source: ObjectView | undefined;
  for (const members of teamLists(ai)) {
    source = members.find((o) => {
      const slot = slots.get(o.id);
      return slot !== undefined && slot.isReady() && !isUnderConstruction(o) && !DISABLED_ANY(o) && !fired.objects.has(o.id);
    });
    if (source !== undefined) break;
  }
  if (source === undefined || (power.sharedSynced && fired.shared.has(power.id))) return null;
  const cands: { o: ObjectView; worth: number }[] = [];
  for (const o of ai.tv.mine) {
    if (!isAlive(o) || isUnderConstruction(o) || o.containedBy !== null) continue;
    if (kind === undefined ? !isUnit(o) : !o.template.kinds.includes(kind)) continue;
    const worth = ownWorth(ai, o, mode);
    if (worth > 0) cands.push({ o, worth });
  }
  const r2 = radius * radius;
  let best: ObjectView | undefined;
  let bestWorth = 0;
  for (const c of cands) {
    let sum = 0;
    for (const d of cands) {
      const dx = d.o.pos.x - c.o.pos.x;
      const dy = d.o.pos.y - c.o.pos.y;
      if (dx * dx + dy * dy <= r2) sum += d.worth;
    }
    if (sum > bestWorth) { bestWorth = sum; best = c.o; }
  }
  if (best === undefined || bestWorth < (minimum ?? Number.MIN_VALUE)) return null;
  return { source, command: { type: 'specialPower', player: ai.player, objects: [source.id], power: power.id, pos: { x: best.pos.x, y: best.pos.y } } };
}

/**
 * Engine extension (2050 plans; EA has no hacking): `skirmishFireHack <power> <category> [minimum hackers]` launches a hack (`power.hackPower`, docs/components/hack-power.md) at the
 * AI's current enemy, from the first of the AI's finished, enabled buildings whose module of the power is ready and that holds at least the minimum number of hackers (default 1).
 * The hack's length is the hackers inside at the launch, so a script waits for a full house rather than spend a three-minute cooldown on one Mite. `category` is a category of the
 * power (`power`, `supply`, `production`, `defences`, `radar`) or `cash`. One launch per module per tick; the module itself is never touched, the order is the ordinary `specialPower`.
 */
export function fireHack(ai: AiPlayer, args: readonly AiArg[]): void {
  const shot = planHack(ai, args);
  if (shot === null) return;
  ai.issue(shot.command);
  firedThisTick(ai).objects.add(shot.source.id);
}

/** The shot `fireHack` gives, or null. Reads only; orders nothing. */
export function planHack(ai: AiPlayer, args: readonly AiArg[]): Shot | null {
  const power = powerOf(ai, args);
  const category = nthString(args, 1);
  const enemy = ai.enemy.current();
  if (power === undefined || category === undefined || enemy === null) return null;
  const minimum = nthNumber(args, 0) ?? 1;
  const slots = slotsByObject(ai, power);
  const fired = firedThisTick(ai);
  for (const o of ai.tv.mine) {
    const slot = slots.get(o.id);
    if (slot === undefined || !slot.isReady() || isUnderConstruction(o) || DISABLED_ANY(o) || fired.objects.has(o.id)) continue;
    if ((o.slots.contain?.used() ?? 0) < minimum) continue;
    return { source: o, command: { type: 'specialPower', player: ai.player, objects: [o.id], power: power.id, targetPlayer: enemy, category } };
  }
  return null;
}

/**
 * Engine extension (2050 plans; EA has no Blackout): `skirmishFireBlackout <power> [minimum engaged] [reach]` fires a no-target power that cuts every enemy's power for a few
 * seconds (`power.blackout`, docs/components/blackout.md) when it will be used: at least `minimum` (default 3) of the AI's finished units, outside any container, are in an engagement
 * (an attack, attack-move, guard or hunt that has a victim) within `reach` (default 350) of a structure of a player that is an enemy of the AI. A Blackout is five seconds against a
 * recharge of minutes, so a quiet map or a lone scout does not spend it. From the first ready module (the module's own object, finished and enabled); one launch per module per tick;
 * the order is the ordinary `specialPower` with no target. No random draw.
 */
export function fireBlackout(ai: AiPlayer, args: readonly AiArg[]): void {
  const shot = planBlackout(ai, args);
  if (shot === null) return;
  ai.issue(shot.command);
  firedThisTick(ai).objects.add(shot.source.id);
}

/** The shot `fireBlackout` gives, or null. Reads only; orders nothing. */
export function planBlackout(ai: AiPlayer, args: readonly AiArg[]): Shot | null {
  const power = powerOf(ai, args);
  if (power === undefined) return null;
  const minimum = nthNumber(args, 0) ?? 3;
  const reach = nthNumber(args, 1) ?? 350;
  const slots = slotsByObject(ai, power);
  const fired = firedThisTick(ai);
  const source = ai.tv.mine.find((o) => {
    const slot = slots.get(o.id);
    return slot !== undefined && slot.isReady() && !isUnderConstruction(o) && !DISABLED_ANY(o) && !fired.objects.has(o.id);
  });
  if (source === undefined) return null;
  const targets: ObjectView[] = [];
  for (const p of ai.w.players) {
    if (p.index === ai.player || p.index === 0 || ai.w.relationship(ai.player, p.index) !== 'enemies') continue;
    for (const o of objectsOfPlayer(ai, p.index)) if (isAlive(o) && o.template.kinds.includes('structure')) targets.push(o);
  }
  if (targets.length === 0) return null;
  const r2 = reach * reach;
  let engaged = 0;
  for (const u of ai.tv.mine) {
    if (!isAlive(u) || isUnderConstruction(u) || !isUnit(u) || u.containedBy !== null) continue;
    const brain = u.slots.ai;
    const victim = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
    if (victim === null) continue;
    if (targets.some((t) => (t.pos.x - u.pos.x) * (t.pos.x - u.pos.x) + (t.pos.y - u.pos.y) * (t.pos.y - u.pos.y) <= r2)) engaged++;
  }
  if (engaged < minimum) return null;
  return { source, command: { type: 'specialPower', player: ai.player, objects: [source.id], power: power.id } };
}

/** How far from a jet-pack target an enemy anti-ground weapon counts as defending it. */
const JET_DEFENCE_RADIUS = 250;
/** How far short of the target the Nomad is dropped, on the side he comes from. */
const JET_LANDING_OFFSET = 60;
/** The Nomad is launched only while he is above this share of his health. */
const JET_MIN_HEALTH = 0.6;

/** Whether an enemy template can shoot at ground targets (a weapon whose `targets` list `ground`); anti-air alone does not defend. */
export function shootsGround(ai: AiPlayer, o: ObjectView): boolean {
  if (!o.template.kinds.includes('canAttack')) return false;
  for (const set of o.template.weaponSets ?? []) {
    for (const w of set.weapons) if (ai.w.content.weapons?.get(w.ref)?.targets.includes('ground') === true) return true;
  }
  return false;
}

/**
 * Engine extension (2050 plans; EA has no jet pack): `skirmishFireJetPack <power> [maxDefence]` launches a unit-hosted, position-targeted jump (`jetPack`, docs/components/jet-pack.md)
 * at an enemy gatherer, supply structure (a supply centre) or power structure, never the base core. A candidate's defence is the build cost of the enemy's finished objects within
 * 250 of it that have a weapon able to hit ground; the least defended candidate wins (the first in object order on a tie) and is attacked only when that defence is below `maxDefence`
 * (default 400, one basic defence). Fired from the first ready, finished, enabled module whose unit is above 60% health and in no engagement; he lands 60 short of the target, on the
 * side he comes from. One launch per module per tick; the order is the ordinary `specialPower` with a position. No random draw.
 */
export function fireJetPack(ai: AiPlayer, args: readonly AiArg[]): void {
  const shot = planJetPack(ai, args);
  if (shot === null) return;
  ai.issue(shot.command);
  firedThisTick(ai).objects.add(shot.source.id);
}

/** The shot `fireJetPack` gives, or null. Reads only; orders nothing. */
export function planJetPack(ai: AiPlayer, args: readonly AiArg[]): Shot | null {
  const power = powerOf(ai, args);
  if (power === undefined) return null;
  const maxDefence = nthNumber(args, 0) ?? 400;
  const slots = slotsByObject(ai, power);
  const fired = firedThisTick(ai);
  const source = ai.tv.mine.find((o) => {
    const slot = slots.get(o.id);
    if (slot === undefined || !slot.isReady() || !isAlive(o) || isUnderConstruction(o) || DISABLED_ANY(o) || fired.objects.has(o.id) || o.containedBy !== null) return false;
    const body = o.slots.body;
    if (body === undefined || !(body.maxHealth > 0) || !(body.health > body.maxHealth * JET_MIN_HEALTH)) return false;
    const brain = o.slots.ai;
    const victim = brain?.engagedVictim !== undefined ? brain.engagedVictim() : (brain?.currentVictim?.() ?? null);
    return victim === null;
  });
  if (source === undefined) return null;
  const enemies: ObjectView[] = [];
  for (const p of ai.w.players) {
    if (p.index === ai.player || p.index === 0 || ai.w.relationship(ai.player, p.index) !== 'enemies') continue;
    for (const o of objectsOfPlayer(ai, p.index)) if (isAlive(o) && !isUnderConstruction(o)) enemies.push(o);
  }
  const guns = enemies.filter((o) => shootsGround(ai, o)).map((o) => ({ x: o.pos.x, y: o.pos.y, cost: ai.w.queries.calcCostToBuild(o.owner, o.template) }));
  const r2 = JET_DEFENCE_RADIUS * JET_DEFENCE_RADIUS;
  let best: ObjectView | undefined;
  let bestDefence = Infinity;
  for (const o of enemies) {
    const t = o.template;
    const isGatherer = isUnit(o) && isHarvesterTemplate(t);
    const isStructureTarget = isStructure(o) && !t.kinds.includes('commandCenter') && (t.kinds.includes('fsSupplyCenter') || isPowerTemplate(t));
    if ((!isGatherer && !isStructureTarget) || o.containedBy !== null) continue;
    let defence = 0;
    for (const g of guns) if ((g.x - o.pos.x) * (g.x - o.pos.x) + (g.y - o.pos.y) * (g.y - o.pos.y) <= r2) defence += g.cost;
    if (defence < bestDefence) { bestDefence = defence; best = o; }
  }
  if (best === undefined || !(bestDefence < maxDefence)) return null;
  const dx = best.pos.x - source.pos.x;
  const dy = best.pos.y - source.pos.y;
  const d = Math.sqrt(dx * dx + dy * dy);
  const k = d > JET_LANDING_OFFSET ? JET_LANDING_OFFSET / d : 0; // too near to step back: land on the target itself
  return { source, command: { type: 'specialPower', player: ai.player, objects: [source.id], power: power.id, pos: { x: best.pos.x - dx * k, y: best.pos.y - dy * k } } };
}

/** `evaluateSkirmishPlayerTechBuildingWithinDistancePerimeter`: a tech building the player neither owns nor is allied to stands within `distance` of the area's circle. */
export function techBuildingWithinDistance(ai: AiPlayer, args: readonly AiArg[]): boolean {
  const player = resolvePlayerToken(ai, firstPlayer(args));
  const poly = areaPolygon(ai, firstArea(args));
  const distance = nthNumber(args, 0);
  if (player === null || poly === null || distance === undefined) return false;
  const { center, radius } = polygonCenter(poly, ai.w.gameData.symmetricFootprints);
  const reach = radius + distance;
  for (const o of ai.w.objects()) {
    if (!o.template.kinds.includes('techBuilding') || o.owner === player) continue;
    if (o.owner !== 0 && ai.w.relationship(player, o.owner) === 'allies') continue;
    const dx = o.pos.x - center.x;
    const dy = o.pos.y - center.y;
    if (dx * dx + dy * dy <= reach * reach) return true;
  }
  return false;
}

/** The neutral player's objects that are unmanned (EA: `DISABLED_UNMANNED`): the faction units a team can capture. */
export function unownedFactionUnits(ai: AiPlayer): ObjectView[] {
  return objectsOfPlayer(ai, 0).filter((o) => ((o.disabled[0] ?? 0) & UNMANNED) !== 0);
}

/** `evaluateSkirmishUnownedFactionUnitComparison`: how many unmanned neutral objects there are, compared. */
export function unownedFactionUnitExists(ai: AiPlayer, args: readonly AiArg[]): boolean {
  const c = cmpAndNumber(args);
  if (c === undefined) return false;
  return compare(unownedFactionUnits(ai).length, c.cmp, c.n);
}

/** `evaluateUnitHealth`: the named object's health percent, rounded half up from its fraction of the starting health, compared. */
export function unitHealth(ai: AiPlayer, args: readonly AiArg[]): boolean {
  const name = nthString(args, 0);
  const c = cmpAndNumber(args);
  if (name === undefined || c === undefined) return false;
  const o = ai.w.named(name);
  const body = o?.slots.body;
  if (o === undefined || body === undefined || !(body.maxHealth > 0)) return false;
  const percent = Math.trunc((body.health * 100 + body.maxHealth / 2) / body.maxHealth);
  return compare(percent, c.cmp, c.n);
}

/** `NAMED_NOT_DESTROYED`: the map object of that name exists and is neither destroyed nor dying (EA's `getUnitNamed` forgets a destroyed object). */
export function namedNotDestroyed(ai: AiPlayer, args: readonly AiArg[]): boolean {
  const name = nthString(args, 0);
  if (name === undefined) return false;
  const o = ai.w.named(name);
  return o !== undefined && isAlive(o);
}
