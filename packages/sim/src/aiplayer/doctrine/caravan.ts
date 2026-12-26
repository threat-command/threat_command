// The Caravan missions (FI-6c-AI R9a, docs/plans/fi-6c-ai.md; the engine is combat/pack.ts, docs/components/pack-unpack.md). One mission engine, three rules on top of it:
//   - Cache relocation (`cacheRelocate`): a supply centre that can pack, with no stocked supply pile within `PILE_NEAR`, packs and goes to the nearest stocked pile that is safe, and unpacks there.
//     The AI relocates the emptied centre and does not build a second one (plan section 6, Q2).
//   - Ark forward Camp (`forwardCamp`): a unit that can unpack into a structure, in an attacking team whose target (or, with no order left, the nearest enemy structure near it) is far from every own production, unpacks near the target when no armed
//     enemy is close. The AI never packs a forward Camp back. The rule names the mechanic (`unpack` into a structure), so Kiln's Hive uses it by data.
//   - Hideout escape (`hideoutEscape`, FI-6c-AI R9b): the HQ (a structure whose `pack` carries what it hosts) below `HIDEOUT_ESCAPE_HURT` of its health, with `HIDEOUT_VALUE` of enemy value within
//     `HIDEOUT_NEAR`, packs and goes to the own structure with the least enemy value within that distance, at least `HIDEOUT_MOVE` away; with none, `HIDEOUT_MOVE` straight away from the
//     threat. It unpacks there and does not pack again for `HIDEOUT_LOCK_TICKS` (the lock is saved with the pass).
//
// A mission is: (pack, when the unit is a structure,) drive to a legal spot found by an outward ring search in a fixed order, unpack. The unit is reserved throughout (`holds`). `objectReplaced`
// re-keys it. It ends at `CARAVAN_TICKS`; a mission that runs out unpacks at the nearest legal spot of where the unit stands. Every press is one the sim's own verdict accepts.
//
// Determinism: no random draw, ties to the lower id, scans in ascending id order at `(id + tick) % SCAN_TICKS`, squared distances, no trigonometry. Saved with the doctrine
// (`persistClasses`) and hashed only while a mission is open, the rules are resting or the Hideout is locked.

import type { Command, HashWriter, ObjectId, ObjectView, TemplateDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { boundingCircleRadius } from '../../spatial/geometry';
import { isAlive, isDozerTemplate, isHarvesterTemplate, isStructure, isUnderConstruction, isUnit, isUnitTemplate } from '../objects';
import type { AiPlayer } from '../player';
import { capabilityOf, TICKS_PER_SECOND } from './capability';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { groundRangeOf } from './taps';
import { enemyObjects, perceives } from './threat';

/** A mission that has run this long (100 s) unpacks at the nearest legal spot of where its unit stands. */
export const CARAVAN_TICKS = 3000;
/** After that, one more window to finish before the mission is given up. */
const GRACE_TICKS = 600;
/** The rules look at each candidate once in this many ticks, at its own offset (its id). */
const SCAN_TICKS = 15;
/** A pack or unpack press that has not changed the unit within this long (the change takes 6 s) is looked at again. */
const PRESS_WAIT = 300;
/** A driving unit is given its move order again at this interval. */
const REDRIVE_TICKS = 120;
/** A unit this close to its spot has arrived. */
const ARRIVE = 30;
/** After a mission that failed, the rules rest for this long (30 s). */
const QUIET_TICKS = 900;

/** A Cache stays while a supply pile with stock lies within this distance of it. */
export const PILE_NEAR = 500;
/** A pile is a destination only with no enemy structure within this distance of it. */
export const PILE_ENEMY = 600;
/** ... and no own supply centre within this distance of it. */
export const PILE_OWN = 500;
/** A harvester this close to the Cache (beyond its own radius), on its way to dock there, keeps it from packing. */
const DOCK_REACH = 80;

/** The forward Camp: the target must be farther than this from the nearest own production, the Ark within `CAMP_NEAR` of the target, and no armed enemy within `CAMP_ARMED` of it. */
export const CAMP_FAR = 800;
export const CAMP_NEAR = 900;
export const CAMP_ARMED = 300;

/** The Hideout escape: the HQ is hurt below this share of its health, with this much enemy value within `HIDEOUT_NEAR` of it (the threat picture's value: armed units and defences). */
export const HIDEOUT_HURT = 0.35;
/**
 * The HQ's own threshold (the forward retreat keeps `HIDEOUT_HURT`). Packing takes 6 s and the Caravan then drives 800, and since the units fight back and re-pick targets (the combat track's merge) a besieged
 * HQ loses about 3 health a tick at the end: a HQ at 35% (about 560 of 1,600) was destroyed in about 4 s, before the pack finished. Measured on aiFray's pressure and base rows (12 matches): the escape began at
 * 35% in 3 matches and the Hideout died in all 3; the tree before that merge (94d0791b7) unpacked it at the new site twice in the pressure row. It packs while it still has the health to get through the pack.
 */
export const HIDEOUT_ESCAPE_HURT = 0.7;
export const HIDEOUT_VALUE = 2000;
export const HIDEOUT_NEAR = 600;
/** It goes at least this far: to an own structure this far away, or this far straight away from the threat. */
export const HIDEOUT_MOVE = 800;
/** After an escape the HQ does not pack again for 180 seconds. */
export const HIDEOUT_LOCK_TICKS = 180 * TICKS_PER_SECOND;

/** A stranded Caravan's rescue search starts this far out (grows by this much per failed attempt, up to `RESCUE_STAGES` stages, then starts over). */
const RESCUE_WIDEN = 240;
const RESCUE_STAGES = 8;

/** The spot search: rings of eight directions, every `SPOT_STEP` out, `SPOT_RINGS` of them. */
const SPOT_STEP = 12;
const SPOT_RINGS = 20;
const DIAG = 0.7071067811865476;
const DIRS: readonly Vec2[] = [{ x: 1, y: 0 }, { x: DIAG, y: DIAG }, { x: 0, y: 1 }, { x: -DIAG, y: DIAG }, { x: -1, y: 0 }, { x: -DIAG, y: -DIAG }, { x: 0, y: -1 }, { x: DIAG, y: -DIAG }];

export type CaravanPhase = 'pack' | 'drive' | 'unpack' | 'done';

/** One mission. Plain data, saved and hashed. */
export interface CaravanMission {
  /** The unit now (re-keyed when the pack or the unpack replaces it). */
  unit: ObjectId;
  /** The `aiRule` emitted on the unpack; '' for none. */
  rule: string;
  /** The structure template the unit unpacks into (the footprint the spot must hold). */
  into: string;
  /** The special power that packs the unit (a structure); null when the unit starts already unpacked (an Ark). */
  packPower: string | null;
  /** The ring search's centre, its first radius, and the point it is oriented toward (the first direction is the one nearest to it). */
  centre: Vec2;
  r0: number;
  from: Vec2;
  phase: CaravanPhase;
  /** The tick the mission began, and the ticks of the last pack/unpack press and last move order (0: none). */
  start: number;
  pressed: number;
  moved: number;
  /** Legal spots skipped (an unpack that was refused there), the chosen spot, and whether the time ran out (the search then runs around the unit). */
  tries: number;
  spot: Vec2 | null;
  forced: boolean;
}

/** What a rule hands to `begin`. */
export interface CaravanPlan {
  readonly unit: ObjectView;
  readonly rule: string;
  /** The template to unpack into. A structure's own template when it packs (it unpacks back into itself); the `unpack` target for an Ark. */
  readonly into: string;
  readonly packPower: string | null;
  readonly centre: Vec2;
  readonly r0: number;
  readonly from: Vec2;
}

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

export interface PackLike { readonly specialPower: string | null; readonly into: string | null; readonly always: boolean; readonly carry?: boolean }

/** The config of the template's `pack` or `unpack` component, or undefined. */
export function packOf(t: TemplateDef, type: 'pack' | 'unpack'): PackLike | undefined {
  return t.components.find((c) => c.type === type)?.config as PackLike | undefined;
}

const isSupplyCentre = (t: TemplateDef): boolean => t.kinds.includes('cashGenerator') || t.kinds.includes('fsSupplyCenter') || t.components.some((c) => c.type === 'dock.supplyCenter');

/** The stock of a supply pile in boxes (a structure with a warehouse dock), or -1 for anything else. */
function stockOf(o: ObjectView): number {
  if (!isStructure(o) || !o.template.kinds.includes('supplySource') || !isAlive(o)) return -1;
  const dock = o.slots.dock;
  return dock?.kind === 'supplyWarehouse' ? dock.boxesStored?.() ?? 0 : -1;
}

/**
 * The first legal spot of an outward ring search around `centre`: radii `r0`, `r0 + SPOT_STEP` ... (a zero radius is the centre alone), eight directions per ring, the first one the nearest to
 * `from` and the rest in turn. A spot is legal when the sim's own placement check (terrain and overlap, the check the unpack makes) accepts the template there. `skip` legal spots are passed
 * over first (the ones an unpack was refused at). Null when none is found.
 */
export function findSpot(ai: AiPlayer, unit: ObjectView, into: string, centre: Vec2, r0: number, from: Vec2, skip: number): Vec2 | null {
  const q = ai.w.queries;
  let first = 0;
  let best = -Infinity;
  for (let i = 0; i < DIRS.length; i++) {
    const dot = (DIRS[i] as Vec2).x * (from.x - centre.x) + (DIRS[i] as Vec2).y * (from.y - centre.y);
    if (dot > best) { best = dot; first = i; }
  }
  let left = skip;
  for (let k = 0; k <= SPOT_RINGS; k++) {
    const r = r0 + k * SPOT_STEP;
    const ring = r === 0 ? 1 : DIRS.length;
    for (let j = 0; j < ring; j++) {
      const dir = DIRS[(first + j) % DIRS.length] as Vec2;
      const p = { x: Math.round(centre.x + dir.x * r), y: Math.round(centre.y + dir.y * r) };
      if (q.isLegalToBuild(unit, into, p, unit.yaw, ['terrain', 'noOverlap']) !== 'ok') continue;
      if (left > 0) { left--; continue; }
      return p;
    }
  }
  return null;
}

/** The enemy value near a point: what the threat picture counts (perceived armed units and defences, not harvesters or dozers) within `r`, and the value-weighted sum of where it stands. */
export interface NearThreat { value: number; x: number; y: number }

export function threatNear(ai: AiPlayer, p: Vec2, r: number): NearThreat {
  const near: NearThreat = { value: 0, x: 0, y: 0 };
  for (const o of enemyObjects(ai)) {
    if (!perceives(o) || d2(o.pos, p) > r * r) continue;
    const t = o.template;
    const cap = capabilityOf(t, ai.w.content);
    if (cap.weapons.length === 0) continue;
    if (!isStructure(o) && (!isUnitTemplate(t) || isDozerTemplate(t) || isHarvesterTemplate(t))) continue;
    near.value += cap.cost;
    near.x += o.pos.x * cap.cost;
    near.y += o.pos.y * cap.cost;
  }
  return near;
}

/** The Hideout escape with no own structure far enough: `HIDEOUT_MOVE` straight away from the threat's value-weighted centre, the first legal spot from there. */
function awayFrom(h: ObjectView, threat: NearThreat, packPower: string, rule = 'hideoutEscape'): CaravanPlan {
  let dx = h.pos.x - threat.x / threat.value;
  let dy = h.pos.y - threat.y / threat.value;
  const len = Math.sqrt(dx * dx + dy * dy);
  if (len > 0) {
    dx /= len;
    dy /= len;
  } else {
    dx = 1;
    dy = 0;
  }
  const centre = { x: Math.round(h.pos.x + dx * HIDEOUT_MOVE), y: Math.round(h.pos.y + dy * HIDEOUT_MOVE) };
  return { unit: h, rule, into: h.template.id, packPower, centre, r0: 0, from: h.pos };
}

export class CaravanPass implements DoctrinePass {
  readonly name = 'caravan';
  /** The open missions, in the order they began. Saved and hashed while any is open. */
  missions_: CaravanMission[] = [];
  /** The rules rest until this tick after a failed mission (0: not resting). Saved and hashed while set. */
  quietUntil = 0;
  /** The Hideout may not pack again before this tick (0: no lock): set when it begins an escape. Saved and hashed while set. */
  hideoutLock = 0;
  /** The forward retreat's own lock (a forward base that packed does not pack again for the same 180 s): kept apart so a forward base packing up never holds back the headquarters' escape. Saved and hashed while set. */
  forwardLock = 0;
  /** Stranded Caravans: how many rescue attempts (or failed missions) have ended with a Caravan still packed since the last unpack. Widens the next rescue's search. Saved and hashed while nonzero. */
  strand = 0;

  holds(id: ObjectId): boolean {
    return this.missions_.some((m) => m.unit === id);
  }

  missions(): readonly PassMission[] {
    return this.missions_.map((m) => ({ pass: this.name, unit: m.unit, start: m.start }));
  }

  /** Begins a mission for a rule (R9a's, and R9b's Hideout escape). False when the unit already has one. `pressed` is the tick of a pack press already given for it (Pack Up's), 0 for none. */
  begin(ctx: PassContext, plan: CaravanPlan, pressed = 0): boolean {
    if (this.holds(plan.unit.id)) return false;
    this.missions_.push({
      unit: plan.unit.id, rule: plan.rule, into: plan.into, packPower: plan.packPower, centre: { x: plan.centre.x, y: plan.centre.y }, r0: plan.r0, from: { x: plan.from.x, y: plan.from.y },
      phase: plan.packPower === null ? 'drive' : 'pack', start: ctx.tick, pressed, moved: 0, tries: 0, spot: null, forced: false,
    });
    return true;
  }

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    if (this.missions_.length > 0) {
      this.rekey(ctx);
      const keep: CaravanMission[] = [];
      const gaveUp: ObjectId[] = [];
      for (const m of this.missions_) {
        if (this.step(ctx, m)) keep.push(m);
        else if (m.phase !== 'done') {
          this.quietUntil = tick + QUIET_TICKS;
          const u = ai.w.get(m.unit);
          // a unit still packed is not sent back to its team (a Caravan has no order to carry): the rescue below unpacks it
          if (u !== undefined && isAlive(u) && isUnit(u)) { if (u.template.kinds.includes('caravan')) this.strand++; else gaveUp.push(u.id); }
        }
      }
      this.missions_ = keep;
      // a mission given up before the unpack: the unit goes back to its team's order (after the mission is dropped, or the reservation would screen the order out)
      for (const id of gaveUp) ctx.rejoin(id);
    }
    if (this.quietUntil !== 0 && tick >= this.quietUntil) this.quietUntil = 0;
    if (this.hideoutLock !== 0 && tick >= this.hideoutLock) this.hideoutLock = 0;
    if (this.forwardLock !== 0 && tick >= this.forwardLock) this.forwardLock = 0;
    for (const o of ai.tv.mine) {
      if ((o.id + tick) % SCAN_TICKS !== 0 || this.holds(o.id) || !isAlive(o) || isUnderConstruction(o) || o.containedBy !== null) continue;
      if (isUnit(o) && o.template.kinds.includes('caravan')) { this.rescue(ctx, o); continue; } // a packed Caravan with no mission: not subject to the rest
      if (this.quietUntil !== 0) continue;
      if (isStructure(o)) {
        this.cacheRule(ctx, o);
        this.hideoutRule(ctx, o);
      } else if (isUnit(o)) this.campRule(ctx, o);
    }
  }

  /**
   * A packed own Caravan that no mission holds (its mission found no legal spot, or ran out of time still driving) is never left a truck: it unpacks at the nearest legal spot of a search
   * that starts at where it stands and widens by `RESCUE_WIDEN` for each attempt that ended without unpacking (cycling after `RESCUE_STAGES`). Ends like any mission, so it is bounded by
   * `CARAVAN_TICKS`; the next scan begins another. No random draw: the radius comes from `strand`, which is saved.
   */
  private rescue(ctx: PassContext, c: ObjectView): void {
    const body = (c.components as readonly { type: string; carried?: string }[]).find((x) => x.type === 'unpack');
    const into = body?.carried;
    if (into === undefined || into === '') return;
    this.begin(ctx, { unit: c, rule: '', into, packPower: null, centre: c.pos, r0: (this.strand % RESCUE_STAGES) * RESCUE_WIDEN, from: c.pos });
    const m = this.missions_[this.missions_.length - 1];
    if (m !== undefined && m.unit === c.id) m.forced = true; // the search is around the unit already: no second fallback
  }

  // ---- the rules -----------------------------------------------------------------------------------------------------------------------

  /** Cache relocation: a supply centre that packs, with no stocked pile near it, goes to the nearest safe stocked pile. */
  private cacheRule(ctx: PassContext, c: ObjectView): void {
    const { ai } = ctx;
    const pack = packOf(c.template, 'pack');
    if (pack === undefined || pack.specialPower === null || !pack.always || !isSupplyCentre(c.template)) return;
    const piles: { o: ObjectView; stock: number }[] = [];
    for (const o of ai.w.objects()) {
      const stock = stockOf(o);
      if (stock >= 0 && ai.w.relationship(ai.player, o.owner) !== 'enemies') piles.push({ o, stock });
    }
    if (piles.some((p) => p.stock > 0 && d2(p.o.pos, c.pos) <= PILE_NEAR * PILE_NEAR)) return;
    if (this.docked(ai, c)) return;
    let dest: ObjectView | null = null;
    let destD = 0;
    for (const p of piles) {
      if (p.stock === 0) continue;
      const d = d2(p.o.pos, c.pos);
      if (dest !== null && d >= destD) continue; // ties go to the lower id (the scan is in id order)
      if (this.guarded(ai, p.o) || this.claimed(ai, p.o, c.id)) continue;
      if (ai.noRush.active() && !ai.noRush.ownsGround(p.o.pos)) continue; // the No-rush window would hold the move: the Cache would sit packed
      dest = p.o;
      destD = d;
    }
    if (dest === null || ai.w.queries.powerTargetVerdict(ai.player, c, pack.specialPower, c.pos) !== null) return;
    this.begin(ctx, { unit: c, rule: 'cacheRelocate', into: c.template.id, packPower: pack.specialPower, centre: dest.pos, r0: boundingCircleRadius(dest.geometry) + boundingCircleRadius(c.geometry), from: c.pos });
  }

  /** A harvester of ours on its way to dock at the Cache, or docked: the Cache stays. */
  private docked(ai: AiPlayer, c: ObjectView): boolean {
    const reach = boundingCircleRadius(c.geometry) + DOCK_REACH;
    return ai.tv.mine.some((h) => h.slots.supplyTruck?.preferredDock === c.id && h.slots.supplyTruck.isCurrentlyFerryingSupplies() && d2(h.pos, c.pos) <= reach * reach);
  }

  /** An enemy structure within `PILE_ENEMY` of the pile. */
  private guarded(ai: AiPlayer, pile: ObjectView): boolean {
    return ai.w.objects().some((o) => isAlive(o) && isStructure(o) && ai.w.relationship(ai.player, o.owner) === 'enemies' && d2(o.pos, pile.pos) <= PILE_ENEMY * PILE_ENEMY);
  }

  /** An own supply centre (other than the one moving) within `PILE_OWN` of the pile. */
  private claimed(ai: AiPlayer, pile: ObjectView, mover: ObjectId): boolean {
    return ai.tv.mine.some((o) => o.id !== mover && isStructure(o) && isSupplyCentre(o.template) && d2(o.pos, pile.pos) <= PILE_OWN * PILE_OWN);
  }

  /**
   * The Hideout escape: a structure that packs and carries what it hosts (the HQ), hurt below `HIDEOUT_ESCAPE_HURT` with `HIDEOUT_VALUE` of enemy value within `HIDEOUT_NEAR`. It goes to the own
   * structure with the least enemy value near it, at least `HIDEOUT_MOVE` away (ties to the lower id), or else `HIDEOUT_MOVE` straight away from the threat. Then it does not pack for 180 s.
   * The same escape for a forward base (`forwardRetreat`): a structure that is not a supply centre and packs only while it came from an unpack (`always` false: a Hive's Drill Yard, an Ark's Camp).
   * A player would not leave a 1,550 carrier to die under the guns of the front it was unpacked at; it packs and goes home with it.
   */
  private hideoutRule(ctx: PassContext, h: ObjectView): void {
    const { ai, tick } = ctx;
    const pack = packOf(h.template, 'pack');
    if (pack === undefined || pack.specialPower === null) return;
    const rule = pack.always && pack.carry === true ? 'hideoutEscape' : !pack.always && !isSupplyCentre(h.template) ? 'forwardRetreat' : null;
    if (rule === null || tick < (rule === 'hideoutEscape' ? this.hideoutLock : this.forwardLock)) return; // each rule has its own lock
    const body = h.slots.body;
    if (body === undefined || !(body.maxHealth > 0) || !(body.health < body.maxHealth * (rule === 'hideoutEscape' ? HIDEOUT_ESCAPE_HURT : HIDEOUT_HURT))) return;
    const threat = threatNear(ai, h.pos, HIDEOUT_NEAR);
    if (threat.value < HIDEOUT_VALUE) return;
    const dest = this.safestStructure(ai, h, new Set());
    if (ai.w.queries.powerTargetVerdict(ai.player, h, pack.specialPower, h.pos) !== null) return;
    const plan: CaravanPlan = dest !== null
      ? { unit: h, rule, into: h.template.id, packPower: pack.specialPower, centre: dest.pos, r0: boundingCircleRadius(dest.geometry) + boundingCircleRadius(h.geometry), from: h.pos }
      : awayFrom(h, threat, pack.specialPower, rule);
    if (this.begin(ctx, plan)) { if (rule === 'hideoutEscape') this.hideoutLock = tick + HIDEOUT_LOCK_TICKS; else this.forwardLock = tick + HIDEOUT_LOCK_TICKS; }
  }

  /** The own structure with the least enemy value near it (ties to the lower id) among those at least `HIDEOUT_MOVE` from `h`, that no mission holds, that are not caravans and are not in `exclude`; null with none. */
  private safestStructure(ai: AiPlayer, h: ObjectView, exclude: ReadonlySet<ObjectId>): ObjectView | null {
    let dest: ObjectView | null = null;
    let destValue = 0;
    for (const o of ai.tv.mine) {
      if (o.id === h.id || exclude.has(o.id) || !isStructure(o) || isUnderConstruction(o) || this.holds(o.id) || o.template.kinds.includes('caravan')) continue;
      if (d2(o.pos, h.pos) < HIDEOUT_MOVE * HIDEOUT_MOVE) continue;
      const v = threatNear(ai, o.pos, HIDEOUT_NEAR).value;
      if (dest === null || v < destValue) {
        dest = o;
        destValue = v;
      }
    }
    return dest;
  }

  /** The forward Camp: a unit that unpacks into a structure, in a team on the attack, far from own production, near the target, with no armed enemy close. */
  private campRule(ctx: PassContext, u: ObjectView): void {
    const { ai } = ctx;
    const unpack = packOf(u.template, 'unpack');
    if (unpack === undefined || unpack.specialPower === null || unpack.into === null) return;
    const into = ai.w.content.template(unpack.into);
    if (into === undefined || !into.kinds.includes('structure')) return;
    const team = ai.teams.teamOf(u.id);
    const order = team === null ? undefined : ai.doctrine.abilities.orders.get(`${team.proto}.${team.id}`);
    let target: Vec2 | undefined;
    if (order?.type === 'attackMove') target = order.to;
    else if (order?.type === 'attackObject') target = ai.w.get(order.target)?.pos;
    if (target === undefined && (u.slots.ai === undefined || u.slots.ai.isIdle())) target = this.nearestFoeStructure(ai, u.pos); // no order left: an idle Ark that arrived beside an enemy base
    // ai-roster D2: a team marching to the map centre (or on a path, or hunting) names a point that is no forward place (on a small map the centre lies within 800 of the own base): the enemy structure the Ark has come
    // within `CAMP_NEAR` of is the target then, as for an idle Ark. The Ark was seen to cross that band with no armed enemy near (numbers in the roster report) and unpack never came.
    const usable = (t: Vec2 | undefined): t is Vec2 => t !== undefined && d2(u.pos, t) <= CAMP_NEAR * CAMP_NEAR && !this.nearOwnProduction(ai, t);
    if (!usable(target)) target = this.nearestFoeStructure(ai, u.pos);
    if (!usable(target)) return;
    for (const o of ai.w.objects()) {
      if (!isAlive(o) || !isUnit(o) || ai.w.relationship(ai.player, o.owner) !== 'enemies' || !perceives(o) || d2(o.pos, u.pos) > CAMP_ARMED * CAMP_ARMED) continue;
      if (groundRangeOf(ai, o) > 0) return;
    }
    if (ai.w.queries.powerTargetVerdict(ai.player, u, unpack.specialPower, u.pos) === 'invalidTarget') return;
    if ((u.slots.contain?.passengers().length ?? 0) > 0) return; // a carrier with riders is an assault: it keeps them and fights (the Wave Assault Ark), only an empty one becomes a Camp
    this.begin(ctx, { unit: u, rule: 'forwardCamp', into: unpack.into, packPower: null, centre: u.pos, r0: 0, from: target });
  }

  /** Whether an own finished production structure stands within `CAMP_FAR` of `p`. */
  private nearOwnProduction(ai: AiPlayer, p: Vec2): boolean {
    return ai.tv.mine.some((o) => isStructure(o) && o.slots.production !== undefined && !isUnderConstruction(o) && d2(o.pos, p) <= CAMP_FAR * CAMP_FAR);
  }

  /** The position of the nearest perceived enemy structure within `CAMP_NEAR` of `p` (ties to the lower id), or undefined. */
  private nearestFoeStructure(ai: AiPlayer, p: Vec2): Vec2 | undefined {
    let best: Vec2 | undefined;
    let bestD = CAMP_NEAR * CAMP_NEAR;
    for (const o of ai.w.objects()) {
      if (!isAlive(o) || !isStructure(o) || ai.w.relationship(ai.player, o.owner) !== 'enemies' || !perceives(o)) continue;
      const d = d2(o.pos, p);
      if (d < bestD) { best = o.pos; bestD = d; }
    }
    return best;
  }

  // ---- the engine ----------------------------------------------------------------------------------------------------------------------

  /** `objectReplaced`: the pack or the unpack made a new object. A pack goes on to the drive; an unpack ends the mission and emits its rule. */
  private rekey(ctx: PassContext): void {
    const { ai } = ctx;
    for (const e of ai.ctx.events ?? []) {
      if (e.type !== 'objectReplaced') continue;
      const m = this.missions_.find((x) => x.unit === e.from);
      if (m === undefined) continue;
      m.unit = e.to;
      if (m.phase === 'pack') {
        m.phase = 'drive';
        m.pressed = 0;
        m.moved = 0;
      } else if (m.phase === 'unpack') {
        m.phase = 'done';
        this.strand = 0;
        if (m.rule !== '') ai.emit({ type: 'aiRule', player: ai.player, rule: m.rule, source: e.to });
      }
    }
  }

  /** One tick of a mission. False when it has ended. */
  private step(ctx: PassContext, m: CaravanMission): boolean {
    const { ai, tick } = ctx;
    if (m.phase === 'done') return false;
    const u = ai.w.get(m.unit);
    if (u === undefined || !isAlive(u)) return false;
    const elapsed = tick - m.start;
    if (elapsed >= CARAVAN_TICKS + GRACE_TICKS) return false;
    if (m.phase === 'pack') {
      if (elapsed >= CARAVAN_TICKS || m.packPower === null) return false; // it never packed: nothing is left to finish
      if (m.pressed === 0 || tick - m.pressed >= PRESS_WAIT) {
        if (ai.w.queries.powerTargetVerdict(ai.player, u, m.packPower, u.pos) !== null) return m.pressed !== 0; // refused at the first press: no mission
        ctx.issue(this.press(ai, u, m.packPower));
        m.pressed = tick;
      }
      return true;
    }
    if (elapsed >= CARAVAN_TICKS && !m.forced) {
      m.forced = true; // out of time: the nearest legal spot of where it stands
      m.centre = { x: u.pos.x, y: u.pos.y };
      m.r0 = 0;
      m.tries = 0;
      m.spot = null;
      m.phase = 'drive';
      m.pressed = 0;
    }
    if (m.spot === null) {
      m.spot = findSpot(ai, u, m.into, m.centre, m.r0, m.from, m.tries);
      if (m.spot === null && !m.forced) { // no spot at the destination: the nearest one where it stands
        m.forced = true;
        m.centre = { x: u.pos.x, y: u.pos.y };
        m.r0 = 0;
        m.tries = 0;
        m.spot = findSpot(ai, u, m.into, m.centre, 0, m.from, 0);
      }
      if (m.spot === null) return false;
    }
    const power = packOf(u.template, 'unpack')?.specialPower ?? null;
    if (power === null) return false;
    if (d2(u.pos, m.spot) > ARRIVE * ARRIVE) {
      if (m.phase === 'unpack') { m.phase = 'drive'; m.pressed = 0; }
      if (m.moved === 0 || tick - m.moved >= REDRIVE_TICKS) {
        ctx.issue({ type: 'move', player: ai.player, objects: [u.id], to: m.spot } satisfies Command);
        m.moved = tick;
      }
      return true;
    }
    m.phase = 'unpack';
    if (m.pressed === 0 || tick - m.pressed >= PRESS_WAIT) {
      const verdict = ai.w.queries.powerTargetVerdict(ai.player, u, power, u.pos);
      if (verdict === 'illegalLocation') { // taken since: the next legal spot
        m.tries++;
        m.spot = null;
        m.phase = 'drive';
        m.pressed = 0;
        m.moved = 0;
      } else if (verdict === null) {
        ctx.issue(this.press(ai, u, power));
        m.pressed = tick;
      }
    }
    return true;
  }

  private press(ai: AiPlayer, u: ObjectView, power: string): Command {
    return { type: 'specialPower', player: ai.player, objects: [u.id], power };
  }

  writeHash(h: HashWriter): void {
    if (this.missions_.length === 0 && this.quietUntil === 0 && this.hideoutLock === 0 && this.forwardLock === 0 && this.strand === 0) return;
    h.u32(this.missions_.length);
    for (const m of this.missions_) {
      h.i32(m.unit); h.str(m.rule); h.str(m.into); h.str(m.packPower ?? ''); h.str(m.phase);
      h.i32(Math.round(m.centre.x)); h.i32(Math.round(m.centre.y)); h.i32(Math.round(m.r0)); h.i32(Math.round(m.from.x)); h.i32(Math.round(m.from.y));
      h.i32(m.start); h.i32(m.pressed); h.i32(m.moved); h.i32(m.tries); h.bool(m.forced);
      h.bool(m.spot !== null);
      if (m.spot !== null) { h.i32(Math.round(m.spot.x)); h.i32(Math.round(m.spot.y)); }
    }
    h.i32(this.quietUntil);
    if (this.hideoutLock !== 0) h.i32(this.hideoutLock); // written only while locked, so a game with no escape hashes as before
    if (this.strand !== 0) h.i32(this.strand);
    if (this.forwardLock !== 0) { h.str('forwardLock'); h.i32(this.forwardLock); } // tagged: the other optional words are bare
  }
}

persistClasses(CaravanPass);
