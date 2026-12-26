// The threat picture (docs/plans/2050-ai-roster.md section 2): what the enemy fields, as the AI perceives it. Every few seconds the doctrine sums the enemy's live objects by what
// they are (air, infantry, vehicles, artillery, defences, detectors, stealth carriers) and by armour, and it keeps stealth evidence: damage taken from an attacker the AI cannot see,
// and enemy objects seen to carry stealth.
//
// Perception goes through ONE function, `perceives`. Today it is the AI's current rule: it sees every enemy object except an undetected stealthed one. If solar.io adopts the 2050 spotter
// rule (review step 1), only that function changes (and scouting, task R7, becomes needed).
//
// Plain data, so it is hashed and saved with the doctrine. Integer sums in object id order, no randomness.

import type { HashWriter, ObjectView, SimEvent } from '../../contracts';
import { hasStatus } from '../../core/status';
import type { BitWords } from '../../contracts';
import { isAlive, isDozerTemplate, isHarvesterTemplate, isStructure, isUnderConstruction, isUnitTemplate } from '../objects';
import type { AiPlayer } from '../player';
import { capabilityOf, TICKS_PER_SECOND } from './capability';

/** Enemy value in aircraft at or above which anti-air is wanted (RU3 counts 1,500; a wave answers from a smaller force). */
export const AIR_THRESHOLD = 1000;
/** Enemy defence value at or above which siege units are wanted. */
export const DEFENCE_THRESHOLD = 1500;
/** A ground weapon with at least this range makes its owner artillery. */
export const ARTILLERY_RANGE = 230;
/** What the enemy's eye counts a Ghost Army decoy as (FI-7 R2): a vehicle of this build cost. A ghost has no weapon, so the armed-units test below would skip it. Placeholder: G retunes it. */
export const GHOST_VALUE = 400;
/** Ticks stealth evidence stays current without a new sign of it (two minutes). */
export const STEALTH_MEMORY_TICKS = 120 * TICKS_PER_SECOND;

export type ThreatClass = 'air' | 'infantry' | 'vehicle' | 'defence';
export const THREAT_CLASSES: readonly ThreatClass[] = ['air', 'infantry', 'vehicle', 'defence'];

export interface ArmorGroup {
  readonly armor: string | null;
  readonly cls: ThreatClass;
  /** Summed build cost of the perceived enemy objects of this armour and class. */
  value: number;
}

export interface ThreatPicture {
  /** Tick it was taken. */
  tick: number;
  /** Total value of the enemy's armed units and defences. */
  total: number;
  air: number;
  infantry: number;
  vehicle: number;
  artillery: number;
  /** Armed structures. */
  defence: number;
  /** The longest ground range among the armed structures. */
  defenceRange: number;
  detectors: number;
  /** Value of perceived objects that carry stealth. */
  stealthValue: number;
  /** Enemy armed objects by (armour, class), sorted by class then armour id. */
  groups: ArmorGroup[];
  /** Damage the enemy deals per tick-weighted value, by damage type, sorted by type. */
  incoming: { type: string; weight: number }[];
}

/** The single place where the AI decides what it perceives: every enemy object except one that is stealthed and undetected, or covered by a Mirage (it shows as a wreck). */
export function perceives(o: ObjectView): boolean {
  const bits = o.status as unknown as BitWords;
  return isAlive(o) && !isUnderConstruction(o) && !(hasStatus(bits, 'stealthed') && !hasStatus(bits, 'detected')) && o.slots.disguise?.disguised()?.guise !== 'wreck'; // a Mirage-covered unit is a scrap heap to the enemy
}

/** Whether an object is something the AI sees as the enemy's (an enemy-owned thing that is not a projectile, a mine or scenery). */
function isFielded(o: ObjectView): boolean {
  const k = o.template.kinds;
  return !k.includes('projectile') && !k.includes('inert') && !k.includes('mine') && !k.includes('crate');
}

function emptyPicture(tick: number): ThreatPicture {
  return { tick, total: 0, air: 0, infantry: 0, vehicle: 0, artillery: 0, defence: 0, defenceRange: 0, detectors: 0, stealthValue: 0, groups: [], incoming: [] };
}

/** The enemy's live objects, ascending id. */
export function enemyObjects(ai: AiPlayer): ObjectView[] {
  const enemy = new Set<number>();
  for (let p = 1; p < ai.w.players.length; p++) if (p !== ai.player && ai.w.relationship(ai.player, p) === 'enemies') enemy.add(p);
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) if (enemy.has(o.owner) && isFielded(o)) out.push(o);
  return out;
}

/** Sums what the enemy fields now. */
export function takeThreatPicture(ai: AiPlayer): ThreatPicture {
  const pic = emptyPicture(ai.tick);
  const content = ai.w.content;
  const groups = new Map<string, ArmorGroup>();
  const incoming = new Map<string, number>();
  for (const o of enemyObjects(ai)) {
    if (!perceives(o)) continue;
    const t = o.template;
    const cap = capabilityOf(t, content);
    if (cap.detector) pic.detectors++;
    if (cap.stealth) pic.stealthValue += cap.cost;
    // FI-7 R2: a ghost (the Ghost Army's decoy, kind `ghost`) is counted as a vehicle at GHOST_VALUE, though it is unarmed: the enemy must answer it as it would a vehicle
    const ghost = t.kinds.includes('ghost');
    if (cap.weapons.length === 0 && !ghost) continue; // an unarmed object is no threat to compose against
    const structure = isStructure(o);
    if (!structure && !ghost && (!isUnitTemplate(t) || isDozerTemplate(t) || isHarvesterTemplate(t))) continue;
    const cost = ghost ? GHOST_VALUE : cap.cost;
    const cls: ThreatClass = structure ? 'defence' : ghost ? 'vehicle' : cap.aircraft ? 'air' : cap.infantry ? 'infantry' : 'vehicle';
    pic.total += cost;
    pic[cls] += cost;
    if (structure) {
      if (cap.groundRange > pic.defenceRange) pic.defenceRange = cap.groundRange;
    } else if (!ghost && cap.groundRange >= ARTILLERY_RANGE) {
      pic.artillery += cost;
    }
    const key = `${cls}|${cap.armor ?? ''}`;
    const g = groups.get(key);
    if (g === undefined) groups.set(key, { armor: cap.armor, cls, value: cost });
    else g.value += cost;
    // what it deals back: each weapon's damage per tick, by damage type, weighted by the object's value
    let dps = 0;
    for (const w of cap.weapons) dps += w.damage / w.shotTicks;
    if (dps > 0) for (const w of cap.weapons) incoming.set(w.damageType, (incoming.get(w.damageType) ?? 0) + cap.cost * (w.damage / w.shotTicks / dps));
  }
  pic.groups = [...groups.values()].sort((a, b) => (a.cls === b.cls ? ((a.armor ?? '') < (b.armor ?? '') ? -1 : (a.armor ?? '') > (b.armor ?? '') ? 1 : 0) : THREAT_CLASSES.indexOf(a.cls) - THREAT_CLASSES.indexOf(b.cls)));
  pic.incoming = [...incoming.keys()].sort().map((type) => ({ type, weight: incoming.get(type) as number }));
  return pic;
}

/** The class with the most value among the ones a unit can be picked to counter (air, infantry, vehicle), or null when the enemy fields none. */
export function largestClass(pic: ThreatPicture): ThreatClass | null {
  let best: ThreatClass | null = null;
  let bestValue = 0;
  for (const c of THREAT_CLASSES) {
    if (c === 'defence') continue;
    if (pic[c] > bestValue) { best = c; bestValue = pic[c]; }
  }
  return best;
}

/**
 * The tick of the latest sign of stealth among this step's events: damage to one of the AI's objects from an enemy attacker it cannot see, or an enemy object seen to give up its
 * stealth (`stealthRevealed`). Returns `prev` when there is none.
 */
export function stealthEvidenceIn(ai: AiPlayer, events: readonly SimEvent[], prev: number): number {
  let latest = prev;
  for (const e of events) {
    if (e.type === 'damaged') {
      if (e.source === null || !ai.tv.mineById.has(e.victim)) continue;
      const src = ai.w.get(e.source);
      if (src === undefined || ai.w.relationship(ai.player, src.owner) !== 'enemies') continue;
      const bits = src.status as unknown as BitWords;
      if (hasStatus(bits, 'stealthed') && !hasStatus(bits, 'detected')) latest = ai.tick;
    } else if (e.type === 'stealthRevealed') {
      const o = ai.w.get(e.id);
      if (o !== undefined && ai.w.relationship(ai.player, o.owner) === 'enemies') latest = ai.tick;
    }
  }
  return latest;
}

/** Stealth is in play: there is evidence within the memory, or a perceived enemy object carries stealth now. */
export function stealthInPlay(pic: ThreatPicture, evidenceTick: number, tick: number): boolean {
  if (pic.stealthValue > 0) return true;
  return evidenceTick >= 0 && tick - evidenceTick <= STEALTH_MEMORY_TICKS;
}

export function writeThreatHash(h: HashWriter, pic: ThreatPicture | null): void {
  if (pic === null) { h.u8(0); return; }
  h.u8(1);
  h.u32(pic.tick);
  for (const v of [pic.total, pic.air, pic.infantry, pic.vehicle, pic.artillery, pic.defence, pic.defenceRange, pic.detectors, pic.stealthValue]) h.i32(Math.trunc(v));
  h.u32(pic.groups.length);
  for (const g of pic.groups) { h.str(g.armor ?? ''); h.u8(THREAT_CLASSES.indexOf(g.cls)); h.i32(Math.trunc(g.value)); }
  h.u32(pic.incoming.length);
  for (const i of pic.incoming) { h.str(i.type); h.f64(i.weight); }
}
