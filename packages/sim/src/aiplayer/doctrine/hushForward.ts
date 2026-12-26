// Argent's Hush goes with the army (docs/components/silence.md, the pulse; hush.ts, when it presses).
//
// Why it is a pass: the Hush has no gun and the plans put it in a team of other units (Wave Heavy: two Vigils and a Hush; with the Netrunner, Sabres and a Hush; with the Skyward, alone). The first
// Vigil goes to Vigil Guard, so that team sits queued at home with the Hush in it, and a Hush that does launch walks to the map's attack point alone and late. Measured on whole matches (map S, 30 minutes):
// the computer's Hush stood within 200 of a silenceable enemy in 32 of 4,093 samples. The pulse rule was never the limit: the Hush was never there.
//
// The rule: an own Hush (a unit with a `silence` component) is reserved by this pass, so no team order moves it. Each scan the pass finds the side's army, the armed ground units that stand more than
// `BASE_RADIUS` from every Command Hub, and takes its main body: the army unit with most army units within `BODY_RADIUS`, and those units (ties to the lower id). The body keeps its anchor unit while
// that unit's group is at least two thirds of the largest, so two groups of a size do not draw the Hush back and forth. With no army out the Hush stays where it is. With one it takes a place relative
// to the main body:
//   - the enemy that the pulse would silence (hush.ts `holdsSilenced`: an ability holder or an aura source) and that stands within `ENGAGE` of a unit of the body is what the army is fighting. When it is
//     worth `SILENCE_VALUE` or more, the Hush stands `HOLD` short of the middle of that enemy (the value-weighted point), on the line from the body's middle to it, so the pulse reaches it;
//   - the place is never past the body's front (the unit farthest toward the enemy) by more than `FRONT_LEAD`: the Hush has no gun and does not lead the charge;
//   - with nothing worth a pulse in the fight, the Hush stands at the body's middle;
//   - when the enemy's armed objects within `DANGER_RADIUS` of the body's middle are worth more than `OUTGUNNED` times the body (build cost), the fight is lost and the Hush is not sent to it: it holds
//     `BASE_RADIUS` out from the nearest Command Hub on the line to the body, the edge of the base the army has left. It goes out again when the odds turn.
// It is ordered again only when the place moves `MOVE_GAP` or more, or, at most once in `RETRY_TICKS`, when it stands idle `MOVE_GAP` or more from it, so a drifting army does not make it jitter and a
// place it cannot reach does not make an order every scan. `aiRule` `hushForward` is told once for each order.
// The pulse itself is hush.ts's rule, untouched: a held Hush still presses (`keepsPowers`, passes.ts).
//
// Determinism: no random draw; the side's objects are scanned in ascending id order; each Hush is looked at once in `SCAN_TICKS`, at its own offset; distances are compared squared except the one square
// root that places a point on its line. Its state is the place each Hush was last sent to (saved with the doctrine; hashed while any is set).

import type { HashWriter, ObjectId, ObjectView, Vec2 } from '../../contracts';
import { persistClasses, persistTransient } from '../../persist/registry';
import { isAlive, isUnderConstruction, isUnit } from '../objects';
import type { AiPlayer } from '../player';
import { holdsSilenced, SILENCE_RADIUS, SILENCE_VALUE } from './hush';
import { costOf } from './kilnShared';
import type { DoctrinePass, PassContext, PassMission } from './passes';
import { perceives } from './threat';

/** Each Hush is looked at once in this many ticks, at its own offset (abilities.ts `SCAN_TICKS`, not imported: abilities.ts imports the pass list, which imports this file). */
const SCAN_TICKS = 15;
/** Armed ground units farther than this from every Command Hub are the army (the base's own units are not). */
export const BASE_RADIUS = 300;
/** The main body is the army units within this distance of its densest unit. */
export const BODY_RADIUS = 300;
/** An enemy counts as what the army is fighting when it stands this close to one of the body's units. */
export const ENGAGE = 350;
/** The Hush stands this far short of the enemy it will silence: inside the pulse radius with room for the enemy to move. */
export const HOLD = SILENCE_RADIUS - 60;
/** The Hush stands this far past the body's front unit at the most: level with it, never ahead (it has no gun). */
export const FRONT_LEAD = 0;
/** The enemy armed objects within this distance of the body's middle are what it faces. */
export const DANGER_RADIUS = 400;
/** The Hush is held back when the enemy armed value in `DANGER_RADIUS` exceeds the body's value by this factor. */
export const OUTGUNNED = 2;
/** The body keeps its anchor while that unit's group has this share (in thirds) of the largest group's units. */
export const KEEP_THIRDS = 2;
/** A Hush that stands idle away from its place is sent there again after this many ticks, no sooner. */
export const RETRY_TICKS = 300;
/** A Hush is ordered again only when the place it should hold has moved this far from the one it was sent to. */
export const MOVE_GAP = 60;

const d2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

/** Whether a unit is an own Hush: it carries the `silence` component. */
const isHush = (o: ObjectView): boolean => o.template.components.some((c) => c.type === 'silence');
const live = (o: ObjectView): boolean => isAlive(o) && !isUnderConstruction(o);
const armed = (o: ObjectView): boolean => o.template.weaponSets !== undefined && o.template.weaponSets.length > 0;

/** The positions of the own Command Hubs. */
function hubsOf(ai: AiPlayer): Vec2[] {
  const hubs: Vec2[] = [];
  for (const o of ai.tv.mine) if (live(o) && o.template.kinds.includes('commandCenter')) hubs.push(o.pos);
  return hubs;
}

/** The armed ground units farther than `BASE_RADIUS` from every Command Hub, in ascending id. */
function armyOf(ai: AiPlayer, hubs: readonly Vec2[]): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.tv.mine) {
    if (!isUnit(o) || !live(o) || o.containedBy !== null || o.layer === 'air' || o.template.kinds.includes('structure') || isHush(o) || !armed(o)) continue;
    if (hubs.some((h) => d2(h, o.pos) <= BASE_RADIUS * BASE_RADIUS)) continue;
    out.push(o);
  }
  return out;
}

/** The army units within `BODY_RADIUS` of `a`, in the order of `army`. */
const groupOf = (army: readonly ObjectView[], a: ObjectView): ObjectView[] => army.filter((b) => d2(a.pos, b.pos) <= BODY_RADIUS * BODY_RADIUS);

/**
 * The main body of the army and its anchor: the group around the army unit that has most army units within `BODY_RADIUS` (ties to the lower id; `army` is in ascending id), except that the group around
 * `prev` is kept while it has at least `KEEP_THIRDS` thirds of that many.
 */
export function mainBody(army: readonly ObjectView[], prev: ObjectId | null): { body: ObjectView[]; anchor: ObjectId } {
  let best: ObjectView[] = [];
  let anchor = army[0] as ObjectView;
  for (const a of army) {
    const around = groupOf(army, a);
    if (around.length > best.length) { best = around; anchor = a; }
  }
  const kept = prev === null ? undefined : army.find((a) => a.id === prev);
  if (kept !== undefined && kept !== anchor) {
    const around = groupOf(army, kept);
    if (around.length * 3 >= best.length * KEEP_THIRDS) return { body: around, anchor: kept.id };
  }
  return { body: best, anchor: anchor.id };
}

const middleOf = (units: readonly ObjectView[]): Vec2 => {
  let cx = 0;
  let cy = 0;
  for (const a of units) {
    cx += a.pos.x;
    cy += a.pos.y;
  }
  return { x: cx / units.length, y: cy / units.length };
};

/** The enemy objects that are alive, finished, seen and out of a container, in each enemy's id order. */
function foesOf(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (let p = 1; p < ai.w.players.length; p++) {
    if (p === ai.player || ai.w.relationship(ai.player, p) !== 'enemies') continue;
    for (const o of ai.w.objectsOf(p)) if (live(o) && perceives(o) && o.containedBy === null) out.push(o);
  }
  return out;
}

/** Whether the enemy's armed objects within `DANGER_RADIUS` of `centre` are worth more than `OUTGUNNED` times the body. */
function outgunned(ai: AiPlayer, foes: readonly ObjectView[], body: readonly ObjectView[], centre: Vec2): boolean {
  let mine = 0;
  for (const b of body) mine += costOf(ai, b);
  let theirs = 0;
  for (const o of foes) if (armed(o) && d2(o.pos, centre) <= DANGER_RADIUS * DANGER_RADIUS) theirs += costOf(ai, o);
  return theirs > OUTGUNNED * mine;
}

/** The point the army's fight is worth a pulse at: the value-weighted middle of the enemy ability holders and aura sources within `ENGAGE` of a unit of the body, or null when they are worth less than `SILENCE_VALUE`. */
function fightPoint(ai: AiPlayer, foes: readonly ObjectView[], body: readonly ObjectView[]): Vec2 | null {
  let value = 0;
  let sx = 0;
  let sy = 0;
  for (const o of foes) {
    if (!holdsSilenced(o) || !body.some((a) => d2(a.pos, o.pos) <= ENGAGE * ENGAGE)) continue;
    const c = costOf(ai, o);
    value += c;
    sx += o.pos.x * c;
    sy += o.pos.y * c;
  }
  return value < SILENCE_VALUE ? null : { x: sx / value, y: sy / value };
}

/** Where the Hush should stand for this body and fight: see the file header. */
export function placeFor(body: readonly ObjectView[], fight: Vec2 | null): Vec2 {
  const centre = middleOf(body);
  if (fight === null) return centre;
  const dd = d2(centre, fight);
  if (dd <= HOLD * HOLD) return centre;
  const len = Math.sqrt(dd);
  const ux = (fight.x - centre.x) / len;
  const uy = (fight.y - centre.y) / len;
  let front = 0;
  for (const a of body) front = Math.max(front, (a.pos.x - centre.x) * ux + (a.pos.y - centre.y) * uy);
  const along = Math.max(0, Math.min(len - HOLD, front + FRONT_LEAD));
  return { x: centre.x + ux * along, y: centre.y + uy * along };
}

/** The point `BASE_RADIUS` out from the nearest Hub on the line to `toward`; `toward` itself when it is nearer than that, null with no Hub. */
function baseEdge(hubs: readonly Vec2[], toward: Vec2): Vec2 | null {
  let hub: Vec2 | null = null;
  for (const h of hubs) if (hub === null || d2(h, toward) < d2(hub, toward)) hub = h;
  if (hub === null) return null;
  const dd = d2(hub, toward);
  if (dd <= BASE_RADIUS * BASE_RADIUS) return toward;
  const len = Math.sqrt(dd);
  return { x: hub.x + ((toward.x - hub.x) / len) * BASE_RADIUS, y: hub.y + ((toward.y - hub.y) / len) * BASE_RADIUS };
}

/** Where every Hush should stand now and the anchor of the body it stands by, or null when no army is out. */
function placeNow(ai: AiPlayer, prev: ObjectId | null): { at: Vec2; anchor: ObjectId } | null {
  const hubs = hubsOf(ai);
  const army = armyOf(ai, hubs);
  if (army.length === 0) return null;
  const { body, anchor } = mainBody(army, prev);
  const centre = middleOf(body);
  const foes = foesOf(ai);
  if (outgunned(ai, foes, body, centre)) return { at: baseEdge(hubs, centre) ?? centre, anchor };
  return { at: placeFor(body, fightPoint(ai, foes, body)), anchor };
}

/** The pass: see the file header. */
export class HushForwardPass implements DoctrinePass {
  readonly name = 'hushForward';
  /** The place each Hush was last sent to, by id. */
  sent = new Map<ObjectId, Vec2>();
  /** The tick each Hush was last sent. */
  sentTick = new Map<ObjectId, number>();
  /** The anchor unit of the body the Hushes last stood by, or null before the first. */
  anchor: ObjectId | null = null;
  /** The Hushes this pass reserved at its last update (a unit it reserves takes no team order); rebuilt every update, so not hashed. */
  reserved = new Set<ObjectId>();
  /** The place each Hush's latest scan wanted it at and that scan's tick; a scan with no place leaves none. Nothing here reads it (`wantedPlace`), so it is neither saved nor hashed. */
  wanted = new Map<ObjectId, { at: Vec2; tick: number }>();

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const hushes = ai.tv.mine.filter((o) => isUnit(o) && isAlive(o) && isHush(o)).sort((a, b) => a.id - b.id);
    this.reserved = new Set(hushes.map((h) => h.id));
    for (const id of [...this.sent.keys()]) {
      if (this.reserved.has(id)) continue;
      this.sent.delete(id);
      this.sentTick.delete(id);
    }
    for (const id of [...this.wanted.keys()]) if (!this.reserved.has(id)) this.wanted.delete(id);
    if (hushes.length === 0) {
      this.anchor = null;
      return;
    }
    let place: { at: Vec2; anchor: ObjectId } | null | undefined;
    for (const hush of hushes) {
      if ((hush.id + tick) % SCAN_TICKS !== 0) continue;
      this.wanted.delete(hush.id);
      if (isUnderConstruction(hush) || hush.containedBy !== null || ctx.backedOff(hush.id)) continue;
      if (place === undefined) {
        place = placeNow(ai, this.anchor);
        this.anchor = place === null ? null : place.anchor;
      }
      if (place === null) continue;
      const at = place.at;
      this.wanted.set(hush.id, { at: { x: at.x, y: at.y }, tick });
      const last = this.sent.get(hush.id);
      const away = d2(hush.pos, at) >= MOVE_GAP * MOVE_GAP;
      if (last === undefined) {
        if (!away) continue;
      } else if (d2(last, at) < MOVE_GAP * MOVE_GAP) {
        // the place has not moved: send it again only if it stands idle short of it, and not twice in `RETRY_TICKS`
        if (!(away && hush.slots.ai?.isIdle() === true && tick - (this.sentTick.get(hush.id) ?? 0) >= RETRY_TICKS)) continue;
      }
      // A smoothed route can clip water. Keep following it rather than replacing it with a path from an invalid ground cell.
      if (hush.pathLayer === 0 && hush.slots.locomotion?.state() === 'moving' && !ai.w.queries.reachable(hush.pos, hush.pos, ['ground'])) continue;
      ctx.issue({ type: 'move', player: ai.player, objects: [hush.id], to: { x: at.x, y: at.y } });
      this.sent.set(hush.id, { x: at.x, y: at.y });
      this.sentTick.set(hush.id, tick);
      ai.emit({ type: 'aiRule', player: ai.player, rule: 'hushForward', source: hush.id });
    }
  }

  /** Where the latest scan of this Hush wants it, or null when that scan gave no place (no army out, or the Hush was left alone) or the last one that did is older than a scan. Read by the balance harness. */
  wantedPlace(id: ObjectId, now: number): Vec2 | null {
    const w = this.wanted.get(id);
    return w === undefined || now - w.tick > SCAN_TICKS ? null : w.at;
  }

  writeHash(h: HashWriter): void {
    if (this.sent.size === 0) return;
    h.u32(this.sent.size);
    for (const id of [...this.sent.keys()].sort((a, b) => a - b)) {
      const p = this.sent.get(id) as Vec2;
      h.i32(id);
      h.i32(Math.round(p.x));
      h.i32(Math.round(p.y));
      h.i32(this.sentTick.get(id) ?? 0);
    }
    h.i32(this.anchor ?? -1);
  }

  holds(id: ObjectId): boolean {
    return this.reserved.has(id);
  }

  keepsPowers(id: ObjectId): boolean {
    return this.reserved.has(id);
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

persistClasses(HushForwardPass);
persistTransient(HushForwardPass, ['wanted'], (p) => { p.wanted = new Map(); });
