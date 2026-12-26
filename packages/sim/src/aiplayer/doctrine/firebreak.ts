// Firebreak as a barrier (docs/plans/2050-generals-kiln-build.md, K14; the power is a `power.lineSpawn` of fire segments): the Firestorm capstone, a 600-long wall of fire along a drawn line for 30 seconds.
//
// While the card is held and a module is ready, the AI looks for an enemy wave on its way to the base: armed enemy ground units within `WAVE_CLUSTER` of a seed (ascending id), worth at least `FIRE_VALUE` of
// build cost, standing between `FIRE_MIN` and `FIRE_RANGE` from the nearest finished structure of the AI and moving toward it (the cost-weighted velocity points at the structure). The line is `FIRE_LENGTH`
// (less `FIRE_MARGIN`) long, perpendicular to the approach, centred `FIRE_AHEAD` in front of the wave on the way to the structure. It is not drawn through the AI's own units (the fire heats them): a line with an own unit
// within `OWN_CLEAR` of it is not pressed. Every press goes through the power's verdict (`powerTargetVerdict`), so the sim accepts what the rule picks. A wave at the gates, a wave walking away, a ready power
// and nothing more never press it: the power is five minutes of reload, the only memory; the pass keeps no state, writes nothing to the hash, and saves nothing.
//
// Determinism: no random draw and no trigonometry; objects in ascending id order; squared distances; the first of equal worths wins.

import type { Command, HashWriter, ObjectId, ObjectView, SpecialPowerDef, Vec2 } from '../../contracts';
import { persistClasses } from '../../persist/registry';
import { isAlive, isStructure, isUnderConstruction, isUnit } from '../objects';
import { costOf, dist2, isDisabled } from './kilnShared';
import type { AiPlayer } from '../player';
import type { DoctrinePass, PassContext, PassMission } from './passes';

/** Each module is looked at once in this many ticks, at its own offset. */
const SCAN_TICKS = 15;
/** The wall's length: the power's own `needTargetLine` of 600. */
export const FIRE_LENGTH = 600;
/** The line is drawn this much short of the power's cap, so rounding in the unit vector never takes it over the squared limit the verdict checks. */
const FIRE_MARGIN = 2;
/** Enemy value (build cost) of the wave that makes the press worth its reload. */
export const FIRE_VALUE = 2500;
/** Units this near a seed are one wave. */
export const WAVE_CLUSTER = 250;
/** The wave counts while it is within this range of the structure it approaches. */
export const FIRE_RANGE = 1500;
/** A wave nearer than this to the structure is already at the gates: the wall would burn the base's own side. */
export const FIRE_MIN = 450;
/** The line's centre stands this far in front of the wave, toward the structure. */
export const FIRE_AHEAD = 300;
/** An own unit within this range of the line keeps it undrawn. */
export const OWN_CLEAR = 60;

/** The Firebreak powers of the content, in id order, read once per content (a module-level cache, never saved or hashed). */
// persist: cache - per content, derived from the rules only (the same content gives the same list), rebuilt on demand after a load
const fireDefs = new WeakMap<object, readonly SpecialPowerDef[]>();
function fireDefsOf(ai: AiPlayer): readonly SpecialPowerDef[] {
  const key = ai.w.content.specialPowers;
  let defs = fireDefs.get(key);
  if (defs === undefined) {
    defs = [...key.values()].filter((d) => d.power === 'firebreak').sort((a, b) => (a.id < b.id ? -1 : 1));
    fireDefs.set(key, defs);
  }
  return defs;
}

/** The armed enemy ground units that are alive and out of a container, in the order the world lists them. */
function enemyGround(ai: AiPlayer): ObjectView[] {
  const out: ObjectView[] = [];
  for (const o of ai.w.objects()) {
    if (o.owner === ai.player || o.owner === 0 || ai.w.relationship(ai.player, o.owner) !== 'enemies') continue;
    if (!isAlive(o) || isUnderConstruction(o) || !isUnit(o) || isStructure(o) || o.layer === 'air' || o.containedBy !== null) continue;
    if (o.template.weaponSets === undefined || o.template.weaponSets.length === 0) continue;
    out.push(o);
  }
  return out;
}

/** Distance squared from `p` to the segment `a`-`b`. */
function segDist2(p: Vec2, a: Vec2, b: Vec2): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby) / len2)) : 0;
  return dist2(p, { x: a.x + abx * t, y: a.y + aby * t });
}

/** The line across the path of the best enemy wave, with its worth; null when none is worth `FIRE_VALUE`. */
export function firebreakLine(ai: AiPlayer): { a: Vec2; b: Vec2; value: number } | null {
  const homes = ai.tv.mine.filter((o) => isStructure(o) && isAlive(o) && !isUnderConstruction(o)).sort((a, b) => a.id - b.id);
  if (homes.length === 0) return null;
  const foes = enemyGround(ai);
  if (foes.length === 0) return null;
  const mine = ai.tv.mine.filter((o) => isUnit(o) && !isStructure(o) && isAlive(o));
  // persist: transient - the build costs looked up by this one call
  const costs = new Map<ObjectId, number>();
  const cost = (e: ObjectView): number => {
    let c = costs.get(e.id);
    if (c === undefined) {
      c = costOf(ai, e);
      costs.set(e.id, c);
    }
    return c;
  };
  let best: { a: Vec2; b: Vec2; value: number } | null = null;
  for (const seed of foes) {
    const wave = foes.filter((e) => dist2(e.pos, seed.pos) <= WAVE_CLUSTER * WAVE_CLUSTER);
    let value = 0;
    let mx = 0;
    let my = 0;
    let vx = 0;
    let vy = 0;
    for (const e of wave) {
      const c = cost(e);
      value += c;
      mx += e.pos.x * c;
      my += e.pos.y * c;
      const v = e.slots.physics?.velocity;
      if (v !== undefined) { vx += v.x * c; vy += v.y * c; }
    }
    if (value < FIRE_VALUE || (best !== null && value <= best.value)) continue;
    const centre = { x: mx / value, y: my / value };
    // the structure the wave is nearest to
    let home = homes[0]!;
    let hd = dist2(home.pos, centre);
    for (const h of homes) {
      const d = dist2(h.pos, centre);
      if (d < hd) { home = h; hd = d; }
    }
    if (hd > FIRE_RANGE * FIRE_RANGE || hd < FIRE_MIN * FIRE_MIN) continue;
    const dx = home.pos.x - centre.x;
    const dy = home.pos.y - centre.y;
    if (vx * dx + vy * dy <= 0) continue; // not coming this way
    const len = Math.sqrt(hd);
    const ux = dx / len;
    const uy = dy / len;
    const px = centre.x + ux * FIRE_AHEAD;
    const py = centre.y + uy * FIRE_AHEAD;
    const half = (FIRE_LENGTH - FIRE_MARGIN) / 2;
    const a = { x: px + uy * half, y: py - ux * half };
    const b = { x: px - uy * half, y: py + ux * half };
    if (mine.some((o) => segDist2(o.pos, a, b) <= OWN_CLEAR * OWN_CLEAR)) continue;
    best = { a, b, value };
  }
  return best;
}

/** The pass: see the file header. */
export class FirebreakPass implements DoctrinePass {
  readonly name = 'firebreak';

  update(ctx: PassContext): void {
    const { ai, tick } = ctx;
    const defs = fireDefsOf(ai);
    if (defs.length === 0) return;
    const sciences = ai.w.players[ai.player]?.sciences;
    for (const def of defs) {
      if (def.requiredScience !== null && sciences?.has(def.requiredScience) !== true) continue; // the card is not held: a player could not press it
      const slots = [...ai.w.powers.modulesOf(ai.player, def.id)].sort((a, b) => a.object.id - b.object.id);
      for (const slot of slots) {
        const src = slot.object;
        if ((src.id + tick) % SCAN_TICKS !== 0 || !slot.isReady() || ctx.backedOff(src.id) || !isAlive(src) || isUnderConstruction(src) || src.containedBy !== null || isDisabled(src)) continue;
        const line = firebreakLine(ai);
        if (line === null) return;
        if (ai.w.queries.powerTargetVerdict(ai.player, src, def.id, line.a, line.b) !== null) return;
        const cmd: Command = { type: 'specialPower', player: ai.player, objects: [src.id], power: def.id, pos: line.a, to: line.b };
        ctx.issue(cmd);
        ai.emit({ type: 'aiRule', player: ai.player, rule: 'firebreak', source: src.id });
        return; // one press: the timer is the player's
      }
    }
  }

  /** Stateless: nothing to hash while idle, or ever. */
  writeHash(_h: HashWriter): void {}

  holds(_id: ObjectId): boolean {
    return false;
  }

  missions(): readonly PassMission[] {
    return [];
  }
}

// Registered for checkpoints like every pass: the doctrine saves the instance (it has no fields, so the save is empty).
persistClasses(FirebreakPass);
