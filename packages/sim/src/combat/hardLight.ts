// Owner: 2050 (FI-7 A2, the Hardline wall). `hardLight`: a wall of hard light that stops direct fire. Spec: docs/components/hard-light.md.
//
// Most 2050 weapons are instant-hit: no projectile object flies, so the projectile collision pass (combat/projectileCollide.ts) never sees the wall and a gun fired across a Hardline line hurt its
// victim as if the wall were not there. A direct health shot (`isDirectHealthShot`: no radius, not flame, poison, radiation, subdual or healing) by an enemy of the wall's owner at a ground victim
// is taken by the wall instead when the straight line from the shooter to the victim crosses the wall's footprint (a box, `majorRadius` along its facing, `minorRadius` across). The wall takes the hit
// through its own armour, so it can be shot down. Not stopped: area and arcing fire (a shell or rocket has a radius, and a projectile that flies is stopped by the collide pass anyway), any shot
// by or at an aircraft (the wall is 20 high; air passes over it), the wall's owner and its allies (hard light lets friendly fire out), and a shooter who stands inside the wall's footprint.
// The nearest wall along the line takes the shot. Dead, unfinished and disabled walls stop nothing.
// The seam is `dealWeaponDamage` (combat/radiusDamage.ts), which asks `hardLightFor` only in a world where some object carries the component (`hardLightActive`): content that does not configure
// the type registers no factory (parts/u2050.ts), so no other world pays for the check or changes. No state, no random draw; the only trig is `dmath`.

import type { HardLightConfig } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, Ctx, HashWriter, SimObject, WeaponDef, World } from '../contracts';
import { hasStatus } from '../core/status';
import { cos, sin } from '../math/dmath';
import { persistClasses } from '../persist/registry';
import type { WeaponBonus } from './data';
import { isDirectHealthShot } from './coverShield';
import { moduleKey } from './slots';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'underConstruction');
const offline = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const airborne = (o: SimObject): boolean => o.layer === 'air' || hasStatus(o.status, 'airborneTarget');

// persist: derived - the worlds that hold a wall, marked by each component's `onCreate` (a load runs it again on every rebuilt object)
const active = new WeakSet<World>();

class HardLight implements Component {
  readonly type = 'hardLight';
  constructor(readonly key: string, readonly obj: SimObject, readonly cfg: HardLightConfig, private readonly world: World) {}

  onCreate(_ctx: Ctx): void { active.add(this.world); }

  /** This wall stops shots: it stands finished, online and with health left. */
  up(): boolean { return !gone(this.obj) && !offline(this.obj) && (this.obj.slots.body?.health ?? 0) > 0; }

  writeHash(_h: HashWriter): void { /* stateless: the line and the footprint are read from the world on each shot */ }
}

export const hardLightFactory: ComponentFactory = {
  type: 'hardLight',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new HardLight(moduleKey(obj, ctx, 'hardLight'), obj, config as HardLightConfig, ctx.world);
  },
};

export const hardLightFactories: readonly ComponentFactory[] = [hardLightFactory];

/** True when some object of this world carries the component. */
export function hardLightActive(world: World): boolean {
  return active.has(world);
}

/**
 * Where the segment from (sx, sy) to (vx, vy) first enters the box of `wall` (the fraction of the way from the shooter, 0 to 1), or null when it never does or the shooter starts inside it.
 * The segment is taken into the wall's own frame (x along its facing) and clipped against the slabs of the footprint.
 */
function crossing(wall: SimObject, sx: number, sy: number, vx: number, vy: number): number | null {
  const g = wall.template.geometry;
  const c = cos(wall.yaw);
  const s = sin(wall.yaw);
  const ax = sx - wall.pos.x;
  const ay = sy - wall.pos.y;
  const bx = vx - wall.pos.x;
  const by = vy - wall.pos.y;
  const x0 = ax * c + ay * s;
  const y0 = -ax * s + ay * c;
  const dx = (bx * c + by * s) - x0;
  const dy = (-bx * s + by * c) - y0;
  if (Math.abs(x0) <= g.majorRadius && Math.abs(y0) <= g.minorRadius) return null; // the shooter stands in the wall
  let lo = 0;
  let hi = 1;
  const slabs: Array<[number, number, number]> = [[x0, dx, g.majorRadius], [y0, dy, g.minorRadius]];
  for (const [p, d, r] of slabs) {
    if (d === 0) {
      if (Math.abs(p) > r) return null;
      continue;
    }
    let t0 = (-r - p) / d;
    let t1 = (r - p) / d;
    if (t0 > t1) [t0, t1] = [t1, t0];
    if (t0 > lo) lo = t0;
    if (t1 < hi) hi = t1;
    if (lo > hi) return null;
  }
  return lo;
}

/**
 * The wall that takes a direct shot at `victim` instead, or null. `shooter` is the firing object (undefined: a launcher that is gone has no line). Pure reads of the world; the caller redirects
 * the damage.
 */
export function hardLightFor(world: World, weapon: WeaponDef, bonus: WeaponBonus, shooter: SimObject | undefined, victim: SimObject): SimObject | null {
  if (shooter === undefined) return null;
  if (!isDirectHealthShot(weapon, bonus)) return null;
  if (airborne(victim) || airborne(shooter)) return null;
  let best: SimObject | null = null;
  let bestAt = 2;
  // Only the objects that carry the component are looked at (the world keeps them, in id order: `objectsWith`), not the whole object table on every direct shot. The same walls in the same
  // order as the walk over `world.objects()` this replaces; the pick below (nearest crossing, then lower id) does not read the order anyway.
  for (const o of world.objectsWith('hardLight')) {
    if (o === victim) continue;
    const w = o.components.find((x): x is HardLight => x instanceof HardLight);
    if (w === undefined || !w.up()) continue;
    if (world.relationship(o.owner, shooter.owner) !== 'enemies') continue;
    const at = crossing(o, shooter.pos.x, shooter.pos.y, victim.pos.x, victim.pos.y);
    if (at === null) continue;
    if (best === null || at < bestAt || (at === bestAt && o.id < best.id)) { best = o; bestAt = at; }
  }
  return best;
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). The component has no state of its own; a load runs `onCreate` again, which marks the rebuilt world.
persistClasses(HardLight);
