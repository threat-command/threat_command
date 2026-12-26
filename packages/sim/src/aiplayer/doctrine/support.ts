// Support duties (docs/plans/2050-ai-roster.md section 7, task R7; feature `support`). Four duties, each read from the mechanic a unit or structure has and never from a name:
//
//   garrison    while an armed enemy is near the base, idle infantry that belong to no wave enter the garrisonable structures nearest it (the AI's own, or an empty neutral one);
//               they leave when the structure falls below a health share, or when the base has been calm for a while
//   transports  a wave with a transport loads its infantry before it leaves home, and the transport unloads them short of the place it is driving to; they then attack-move on to it
//   escorts     a healer, an aura carrier or a detector in a wave follows the centre of the rest of the wave instead of hunting on its own
//   healing     an idle, hurt infantry that belongs to no wave enters a healing transport (a `container.transport` that regenerates its riders); the transport empties when all are mended
//   riders      an empty rider vehicle (`container.riderChange`) takes the idle infantry that belongs to no wave and fits its rows, the one whose weapon set hits hardest
//
// Scouting (the spotter rule) is not adopted, so there is no scout.
//
// The static detector at home is the `composition` defence choice (doctrine/composition.ts `chooseDefence`); the detector that rides with a wave is added to the wave by the same
// feature and made to ride here. Determinism: lists in id order, ties broken by id, no draws, integer thresholds and + - * / only (docs/components/dmath.md).

import type { HashWriter, ObjectId, ObjectView, SimObject, TemplateDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit, isUnitTemplate } from '../objects';
import type { AiPlayer } from '../player';
import type { TeamInstance } from '../state';
import { capabilityOf, weaponSetDps } from './capability';
import { enemyObjects, perceives } from './threat';
import { shieldHides } from '../world';

/** Passes between two garrison and healing scans (a scan reads every enemy object). */
export const SCAN_EVERY = 2;
/** An armed enemy this close to one of the AI's finished structures is an attack on the base (distance, squared in use). */
export const ATTACK_RADIUS = 700;
/** Idle infantry within this distance of the attack take part in the defence. */
export const RALLY_RADIUS = 1000;
/** A garrison is used when it stands this close to the attack. */
export const GARRISON_RADIUS = 800;
/** Percent of its health a structure must have to be entered, and below which its garrison leaves (the gap keeps a unit from walking back in at once). */
export const ENTER_SHARE = 60;
export const LEAVE_SHARE = 40;
/** Ticks without an attack before the garrisons empty (20 seconds). */
export const CALM_TICKS = 600;

/** A transport and the infantry it loads must be this close to one another (distance). */
export const LOAD_RADIUS = 500;
/** A wave is still at home while its centre is this close to a structure of the AI (distance). */
export const HOME_RADIUS = 600;
/** A transport unloads when it is this close to where it is going (distance), or this close to an armed enemy. */
export const UNLOAD_RANGE = 450;
export const CONTACT_RANGE = 350;
/** Ticks the unloaded riders are given to get out and be sent on (10 seconds). */
export const DROP_TICKS = 300;

/** An escort farther than this from the centre of its wave is sent to it (distance). */
export const FOLLOW_DISTANCE = 150;

/** Idle infantry below this percent of health look for a healing transport, within this distance; a healing transport empties when everybody inside is at or above `HEALED_SHARE`. */
export const HURT_SHARE = 50;
export const HEALED_SHARE = 90;
export const HEAL_RADIUS = 600;

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);
const share = (o: ObjectView): number => {
  const b = o.slots.body;
  return b === undefined || b.maxHealth <= 0 ? 100 : (b.health * 100) / b.maxHealth;
};
const asSim = (o: ObjectView): SimObject => o as unknown as SimObject;

/** Riders that left a transport and the place the transport was bound for, until they are out and sent on. */
export interface Drop {
  unit: ObjectId;
  x: number;
  y: number;
  /** Tick the transport was told to unload. */
  since: number;
}

/** A rider sent to board a rider vehicle, until it is inside, or gone, or the walk has taken too long. */
export interface Boarding {
  rider: ObjectId;
  bike: ObjectId;
  /** Tick the order was given. */
  since: number;
}

/** Ticks a rider is given to walk to its rider vehicle and get in (20 seconds). */
export const BOARD_TICKS = 600;

/** The support state: what the doctrine remembers between passes. Written (hashed and saved) only with the feature on. */
export class SupportState {
  /** Structures the AI sent infantry into for a defence, ascending. */
  garrisons: ObjectId[] = [];
  /** Healing transports the AI sent hurt infantry into, ascending. */
  healers: ObjectId[] = [];
  drops: Drop[] = [];
  /** Riders sent to board a rider vehicle, in the order they were sent. */
  boarding: Boarding[] = [];
  /** Tick an armed enemy was last near the base (-1: never). */
  lastAttack = -1;

  writeHash(h: HashWriter): void {
    h.i32(this.lastAttack);
    h.u32(this.garrisons.length);
    for (const g of this.garrisons) h.u32(g);
    h.u32(this.healers.length);
    for (const g of this.healers) h.u32(g);
    h.u32(this.drops.length);
    for (const d of this.drops) { h.u32(d.unit); h.i32(Math.round(d.x)); h.i32(Math.round(d.y)); h.i32(d.since); }
    h.u32(this.boarding.length);
    for (const b of this.boarding) { h.u32(b.rider); h.u32(b.bike); h.i32(b.since); }
  }
}
persistClasses(SupportState);

/** Whether a team is a wave: the plan gave it a generic hook (the same test `composition` uses). */
function isWave(ai: AiPlayer, inst: TeamInstance): boolean {
  return ai.teams.def(inst).genericHooks.length > 0;
}

const isRider = (ai: AiPlayer, o: ObjectView): boolean => isUnit(o) && !isStructure(o) && o.containedBy === null && capabilityOf(o.template, ai.w.content).infantry;
const idle = (o: ObjectView): boolean => o.slots.ai?.isIdle() === true;

/** The seats a container has free. */
const seatsOf = (o: ObjectView): number => (o.slots.contain === undefined ? 0 : o.slots.contain.capacity() - o.slots.contain.used());

/** A transport that regenerates its riders. */
function healsRiders(o: ObjectView): boolean {
  for (const c of o.template.components) {
    if (c.type !== 'container.transport') continue;
    const v = (c.config as { healthRegenPercentPerTick?: unknown } | null)?.healthRegenPercentPerTick;
    if (typeof v === 'number' && v > 0) return true;
  }
  return false;
}

/** A garrisonable structure of the AI's, or an empty neutral one (`ActionManager::canPlayerGarrison`): the garrison, if the structure has one to give. */
function garrisonOf(ai: AiPlayer, o: ObjectView): boolean {
  if (!isStructure(o) || !isAlive(o) || isUnderConstruction(o) || o.slots.garrison === undefined) return false;
  return o.owner === ai.player || (o.owner === 0 && o.slots.garrison.used() === 0);
}

/** The nearest armed enemy to one of the AI's finished structures, within `ATTACK_RADIUS`; null when there is none. Ties go to the lower id. */
function attackOn(ai: AiPlayer, enemies: readonly ObjectView[]): Vec2 | null {
  const own = ai.tv.mine.filter((o) => isStructure(o) && !isUnderConstruction(o));
  if (own.length === 0) return null;
  let best: ObjectView | null = null;
  let bestD = ATTACK_RADIUS * ATTACK_RADIUS + 1;
  for (const e of enemies) {
    if (!isUnitTemplate(e.template)) continue;
    for (const s of own) {
      const d = dist2(e.pos, s.pos);
      if (d < bestD) { bestD = d; best = e; }
    }
  }
  return best === null ? null : { x: best.pos.x, y: best.pos.y };
}

/** The armed, perceived enemy units (ascending id). */
function armedEnemies(ai: AiPlayer): ObjectView[] {
  return enemyObjects(ai).filter((o) => perceives(o) && capabilityOf(o.template, ai.w.content).weapons.length > 0);
}

/** A rider vehicle's rows, read from its template's `container.riderChange` config (none for any other template). */
function riderRowsOf(t: TemplateDef): { template: string; weaponSetFlag: string | null }[] {
  for (const c of t.components) {
    if (c.type !== 'container.riderChange') continue;
    const riders = (c.config as { riders?: unknown } | null)?.riders;
    if (!Array.isArray(riders)) return [];
    const out: { template: string; weaponSetFlag: string | null }[] = [];
    for (const r of riders as { template?: unknown; weaponSetFlag?: unknown }[]) {
      if (typeof r.template !== 'string') continue;
      out.push({ template: r.template, weaponSetFlag: typeof r.weaponSetFlag === 'string' ? r.weaponSetFlag : null });
    }
    return out;
  }
  return [];
}

/**
 * An empty rider vehicle fights as nothing until a rider boards it. Each one with no rider on its way takes the idle infantry that belong to no wave, near it, and fit its
 * rows: the rider whose weapon set gives the vehicle the most damage per tick (ties to the lower id). A rider is taken once per pass (`claimed`), and the engine refuses a
 * scuttled vehicle. A boarding is remembered (`st.boarding`) until the rider is inside, dead, or the walk has taken `BOARD_TICKS`.
 */
function riderDuty(ai: AiPlayer, st: SupportState, claimed: Set<ObjectId>): void {
  st.boarding = st.boarding.filter((b) => {
    const r = ai.w.get(b.rider);
    const bike = ai.w.get(b.bike);
    if (r === undefined || !isAlive(r) || bike === undefined || !isAlive(bike)) return false;
    if (r.containedBy !== null || ai.tick - b.since > BOARD_TICKS) return false;
    return true;
  });
  for (const b of st.boarding) claimed.add(b.rider);
  const bikes = ai.tv.mine
    .filter((o) => !isStructure(o) && isAlive(o) && o.slots.rider?.rider() === null && riderRowsOf(o.template).length > 0)
    .filter((o) => !st.boarding.some((b) => b.bike === o.id))
    .sort((a, b) => a.id - b.id);
  if (bikes.length === 0) return;
  const pool = ai.tv.mine.filter((o) => {
    if (!isRider(ai, o) || !idle(o) || claimed.has(o.id)) return false;
    const team = ai.teams.teamOf(o.id);
    return team === null || !isWave(ai, team);
  });
  for (const bike of bikes) {
    const rows = riderRowsOf(bike.template);
    let best: { rider: ObjectView; dps: number } | null = null;
    for (const r of pool) {
      if (claimed.has(r.id) || dist2(r.pos, bike.pos) > RALLY_RADIUS * RALLY_RADIUS) continue;
      if (bike.slots.contain?.canContain(asSim(r)) !== true) continue;
      const row = rows.find((x) => x.template === r.template.id);
      if (row === undefined) continue;
      const dps = weaponSetDps(bike.template, row.weaponSetFlag ?? '', ai.w.content);
      if (best === null || dps > best.dps || (dps === best.dps && r.id < best.rider.id)) best = { rider: r, dps };
    }
    if (best === null) continue;
    claimed.add(best.rider.id);
    st.boarding.push({ rider: best.rider.id, bike: bike.id, since: ai.tick });
    ai.issue({ type: 'enter', player: ai.player, objects: [best.rider.id], target: bike.id });
  }
}

function garrisonDuty(ai: AiPlayer, st: SupportState, enemies: readonly ObjectView[], claimed: Set<ObjectId>): void {
  const tick = ai.tick;
  const attack = attackOn(ai, enemies);
  if (attack !== null) st.lastAttack = tick;
  // leave: a structure that is too hurt, or a base that has been calm
  const calm = attack === null && tick - st.lastAttack >= CALM_TICKS;
  const keep: ObjectId[] = [];
  for (const id of st.garrisons) {
    const b = ai.w.get(id);
    if (b === undefined || !isAlive(b) || b.slots.garrison === undefined) continue;
    if (b.slots.garrison.used() === 0 && calm) continue;
    if (share(b) < LEAVE_SHARE || calm) {
      if (b.slots.garrison.used() > 0) ai.issue({ type: 'evacuate', player: ai.player, objects: [id] });
      continue;
    }
    keep.push(id);
  }
  st.garrisons = keep;
  if (attack === null) return;
  // enter: idle infantry that belong to no wave, near the attack, into the structures nearest it
  const riders = ai.tv.mine.filter((o) => {
    if (!isRider(ai, o) || !idle(o) || claimed.has(o.id) || dist2(o.pos, attack) > RALLY_RADIUS * RALLY_RADIUS) return false;
    const team = ai.teams.teamOf(o.id);
    return team === null || !isWave(ai, team);
  });
  if (riders.length === 0) return;
  const hosts = ai.w.objects()
    .filter((o) => garrisonOf(ai, o) && seatsOf(o) > 0 && (o.owner !== ai.player || share(o) >= ENTER_SHARE) && dist2(o.pos, attack) <= GARRISON_RADIUS * GARRISON_RADIUS && !shieldHides(ai, o)) // inside an enemy base shield the sim refuses the enter (targetNotVisible)
    .sort((a, b) => dist2(a.pos, attack) - dist2(b.pos, attack) || a.id - b.id);
  const left = new Set(riders.map((r) => r.id));
  for (const host of hosts) {
    if (left.size === 0) break;
    const pool = riders.filter((r) => left.has(r.id)).sort((a, b) => dist2(a.pos, host.pos) - dist2(b.pos, host.pos) || a.id - b.id);
    const take = pool.filter((r) => host.slots.contain?.canContain(asSim(r)) === true).slice(0, seatsOf(host));
    if (take.length === 0) continue;
    for (const r of take) { left.delete(r.id); claimed.add(r.id); }
    ai.issue({ type: 'enter', player: ai.player, objects: take.map((r) => r.id), target: host.id });
    if (!st.garrisons.includes(host.id)) st.garrisons.push(host.id);
  }
  st.garrisons.sort((a, b) => a - b);
}

/** The centre of a group of objects. */
function centreOf(os: readonly ObjectView[]): Vec2 {
  let x = 0;
  let y = 0;
  for (const o of os) { x += o.pos.x; y += o.pos.y; }
  return { x: x / os.length, y: y / os.length };
}

/** Where a transport is going: the end of its move order, or the position of the object it attacks. */
function destinationOf(ai: AiPlayer, o: ObjectView): Vec2 | null {
  const g = o.slots.ai?.goal();
  if (g === undefined) return null;
  if (g.kind === 'move' || g.kind === 'attackMove' || g.kind === 'attackPosition') return g.to;
  if (g.kind === 'attackObject') {
    const t = ai.w.get(g.target);
    return t === undefined ? null : t.pos;
  }
  return null;
}

function waveDuties(ai: AiPlayer, st: SupportState, enemies: readonly ObjectView[] | null): void {
  const ownStructures = ai.tv.mine.filter((o) => isStructure(o) && !isUnderConstruction(o));
  for (const inst of ai.teams.instances) {
    if (!inst.active || !isWave(ai, inst)) continue;
    const members = ai.teams.liveMembers(inst).filter((o) => !isStructure(o));
    if (members.length === 0) continue;
    const transports = members.filter((o) => o.template.kinds.includes('transport') && o.slots.contain !== undefined && o.slots.garrison === undefined && o.slots.contain.capacity() > 0);
    const centre = centreOf(members);
    const atHome = ownStructures.some((s) => dist2(s.pos, centre) <= HOME_RADIUS * HOME_RADIUS);

    // load, before the wave leaves
    if (atHome && transports.length > 0) {
      const rooms = transports.map((t) => ({ t, room: seatsOf(t), take: [] as ObjectId[] }));
      for (const u of members) {
        if (u.template.kinds.includes('transport') || u.containedBy !== null || !isRider(ai, u)) continue;
        const slots = Math.max(1, u.template.transportSlots ?? 1);
        const r = rooms.find((x) => x.room >= slots && dist2(x.t.pos, u.pos) <= LOAD_RADIUS * LOAD_RADIUS && x.t.slots.contain?.canContain(asSim(u)) === true);
        if (r === undefined) continue;
        r.room -= slots;
        r.take.push(u.id);
      }
      for (const r of rooms) if (r.take.length > 0) ai.issue({ type: 'enter', player: ai.player, objects: r.take, target: r.t.id });
    }

    // unload, short of where the transport is going
    for (const t of transports) {
      if ((t.slots.contain?.used() ?? 0) === 0 || atHome) continue;
      const to = destinationOf(ai, t);
      const near = to !== null && dist2(t.pos, to) <= UNLOAD_RANGE * UNLOAD_RANGE;
      const contact = !near && enemies !== null && enemies.some((e) => dist2(e.pos, t.pos) <= CONTACT_RANGE * CONTACT_RANGE);
      if (!near && !contact) continue;
      const riders = t.slots.contain?.passengers() ?? [];
      if (st.drops.some((d) => riders.includes(d.unit))) continue; // already told to unload
      const aim = to ?? (enemies?.find((e) => dist2(e.pos, t.pos) <= CONTACT_RANGE * CONTACT_RANGE)?.pos ?? t.pos);
      for (const id of riders) st.drops.push({ unit: id, x: aim.x, y: aim.y, since: ai.tick });
      ai.issue({ type: 'evacuate', player: ai.player, objects: [t.id] });
    }

    // escorts ride with the rest of the wave
    const escorts: ObjectView[] = [];
    const core: ObjectView[] = [];
    for (const o of members) {
      if (o.containedBy !== null) continue;
      const cap = capabilityOf(o.template, ai.w.content);
      (cap.support || cap.detector || cap.jammer ? escorts : core).push(o);
    }
    if (escorts.length === 0 || core.length === 0) continue;
    const mid = centreOf(core);
    const far = escorts.filter((o) => {
      if (dist2(o.pos, mid) <= FOLLOW_DISTANCE * FOLLOW_DISTANCE) return false;
      const g = o.slots.ai?.goal();
      return !(g !== undefined && g.kind === 'move' && dist2(g.to, mid) <= FOLLOW_DISTANCE * FOLLOW_DISTANCE);
    });
    if (far.length > 0) ai.issue({ type: 'move', player: ai.player, objects: far.map((o) => o.id), to: mid });
  }
}

/** Riders unloaded by a transport go on to where it was bound once they are out. */
function sendDrops(ai: AiPlayer, st: SupportState): void {
  const go: Map<string, { ids: ObjectId[]; to: Vec2 }> = new Map();
  const keep: Drop[] = [];
  for (const d of st.drops) {
    const u = ai.tv.mineById.get(d.unit);
    if (u === undefined || ai.tick - d.since > DROP_TICKS) continue;
    if (u.containedBy !== null || !idle(u)) { keep.push(d); continue; } // still inside, or walking out of the door: wait until it stands
    const key = `${d.x},${d.y}`;
    const g = go.get(key) ?? { ids: [], to: { x: d.x, y: d.y } };
    g.ids.push(u.id);
    go.set(key, g);
  }
  for (const g of [...go.values()]) ai.issue({ type: 'attackMove', player: ai.player, objects: g.ids, to: g.to });
  st.drops = keep;
}

function healingDuty(ai: AiPlayer, st: SupportState, claimed: Set<ObjectId>): void {
  const keep: ObjectId[] = [];
  for (const id of st.healers) {
    const c = ai.w.get(id);
    if (c === undefined || !isAlive(c) || c.slots.contain === undefined) continue;
    const inside = c.slots.contain.passengers().map((p) => ai.w.get(p)).filter((p): p is ObjectView => p !== undefined);
    if (inside.every((p) => share(p) >= HEALED_SHARE)) {
      if (inside.length > 0) ai.issue({ type: 'evacuate', player: ai.player, objects: [id] });
      continue;
    }
    keep.push(id);
  }
  st.healers = keep;
  const hurt = ai.tv.mine.filter((o) => isRider(ai, o) && idle(o) && !claimed.has(o.id) && share(o) < HURT_SHARE && (ai.teams.teamOf(o.id) === null || !isWave(ai, ai.teams.teamOf(o.id) as TeamInstance)));
  if (hurt.length === 0) return;
  const carriers = ai.tv.mine.filter((o) => !isStructure(o) && o.containedBy === null && o.slots.contain !== undefined && healsRiders(o) && seatsOf(o) > 0 && ai.teams.teamOf(o.id) === null);
  const left = new Set(hurt.map((h) => h.id));
  for (const c of carriers) {
    if (left.size === 0) break;
    const pool = hurt.filter((h) => left.has(h.id) && dist2(h.pos, c.pos) <= HEAL_RADIUS * HEAL_RADIUS && c.slots.contain?.canContain(asSim(h)) === true).sort((a, b) => dist2(a.pos, c.pos) - dist2(b.pos, c.pos) || a.id - b.id).slice(0, seatsOf(c));
    if (pool.length === 0) continue;
    for (const h of pool) { left.delete(h.id); claimed.add(h.id); }
    ai.issue({ type: 'enter', player: ai.player, objects: pool.map((h) => h.id), target: c.id });
    if (!st.healers.includes(c.id)) st.healers.push(c.id);
  }
  st.healers.sort((a, b) => a - b);
}

/** One doctrine pass of the `support` feature. */
export function runSupport(ai: AiPlayer, st: SupportState, pass: number): void {
  const scan = pass % SCAN_EVERY === 0;
  // the enemy list is read once per scan pass, and only when a duty needs it
  const needsEnemies = scan && (st.garrisons.length > 0 || ai.teams.instances.length > 0 || ai.tv.mine.some((o) => isRider(ai, o) && idle(o)));
  const enemies = needsEnemies ? armedEnemies(ai) : null;
  waveDuties(ai, st, enemies);
  sendDrops(ai, st);
  if (!scan) return;
  const claimed = new Set<ObjectId>();
  riderDuty(ai, st, claimed);
  garrisonDuty(ai, st, enemies ?? [], claimed);
  healingDuty(ai, st, claimed);
}
