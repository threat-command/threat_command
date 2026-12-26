// "No rush" (game setup, `SimConfig.noRushTicks`): for the first N ticks of game time a skirmish AI starts no aggression. It is ONE gate, the AI's only lever: every command an AI
// controller gives goes through `AiPlayer.issue`, which asks `NoRush.screen` first. Nothing else in the AI knows about the window, so the base building, expansion, gathering,
// research, training and the script engine's counters, timers and team building all run exactly as before and the AI comes out of the window with a built-up army.
//
// What is held (the AI's own ground is its base circle plus a margin, and a margin around each of its structures):
//   - hunt orders (`hunt`, `commandButtonHunt`): they go anywhere, so they are always held;
//   - any order aimed at a spot or a target outside the AI's own ground: attack, attack-move, attack-area, move, guard-area and follow-path orders (a path counts by where it ends),
//     and special powers and weapons given a target or a spot (superweapons, strikes), whoever they are aimed at.
// What still goes out: orders at home (guard the base, rally to the base, shoot an enemy that stands inside the base or an expansion), everything that is not an order to units, and powers
// that take no aim. Idle AI units keep their own mood check (`ai/states/idle.ts`): they shoot what comes within weapon range and do not pursue it.
//
// A held order is not lost. Run from a team's sequential script it makes the script wait on that step (`SequentialRun.hold`), so the team resumes its attack where it left off. Run from
// anywhere else it is kept and given when the window ends, unless the unit has meanwhile been given another order. A held power is dropped: the script that fired it asks again.
// Off (no window) the gate is never built into the hash and `screen` is a single comparison.

import type { Command, HashWriter, ObjectId, Vec2 } from '../contracts';
import { persistClasses } from '../persist/registry';
import { isStructure } from './objects';
import type { AiPlayer } from './player';
import { closestOnPath, polygonCenter, polygonNamed, walkPath } from './world';

/** How far past the base circle, and past each own structure, the AI's own ground reaches. */
export const OWN_GROUND_MARGIN = 150;

/** Orders to units: a later one of these given to a unit replaces a held one. */
const UNIT_ORDERS: ReadonlySet<Command['type']> = new Set(['hunt', 'commandButtonHunt', 'attackObject', 'attackArea', 'guardArea', 'attackMove', 'move', 'followPath', 'stop']);

const dist2 = (a: Vec2, b: Vec2): number => (a.x - b.x) * (a.x - b.x) + (a.y - b.y) * (a.y - b.y);

export class NoRush {
  /** Orders held for the end of the window, oldest first. */
  held: Command[] = [];
  /** True while the rule engine runs a team's sequential script action: a held order then holds the script instead of being kept. */
  inSequential = false;
  /** Set by `screen` when it held an order; the rule engine reads and clears it around a sequential action. */
  blocked = false;

  constructor(private readonly ai: AiPlayer) {}

  /** `QuietGate`: whether a spot is the AI's own ground. */
  ownsGround(pos: Vec2): boolean {
    return this.ownGround(pos);
  }

  /** Whether the AI may not start aggression this tick. */
  active(): boolean {
    const n = this.ai.w.noRushTicks;
    return n !== null && this.ai.tick < n;
  }

  /** Checks a screened intent without adding to, or replacing anything in, the no-rush queue. */
  allows(c: Command): boolean {
    return !this.active() || !this.aggressive(c);
  }

  /** The gate: true when the command may go out now. A command held here has been kept or dropped as the header says. */
  screen(c: Command): boolean {
    if (!this.active()) return true;
    if (!this.aggressive(c)) {
      if (UNIT_ORDERS.has(c.type) && this.held.length > 0) this.forget(c);
      return true;
    }
    this.blocked = true;
    if (UNIT_ORDERS.has(c.type)) {
      this.forget(c);
      if (!this.inSequential) this.held.push(c);
    }
    return false;
  }

  /** At the end of the window: the held orders go out, to the units that are still alive and have not been given another order since. */
  release(): void {
    if (this.held.length === 0 || this.active()) return;
    const held = this.held;
    this.held = [];
    for (const c of held) {
      if (!('objects' in c)) continue;
      const objects = c.objects.filter((id) => this.ai.tv.mineById.has(id));
      if (objects.length > 0) this.ai.issue({ ...c, objects } as Command);
    }
  }

  writeHash(h: HashWriter): void {
    if (this.held.length === 0) return; // an AI that holds nothing hashes as before
    h.u8(0x5e);
    h.u32(this.held.length);
    for (const c of this.held) {
      h.str(c.type);
      const objects = 'objects' in c ? c.objects : [];
      h.u32(objects.length);
      for (const id of objects) h.u32(id);
    }
  }

  /** The held orders to the objects of `c` are void: the units have a newer one. */
  private forget(c: Command): void {
    if (!('objects' in c) || this.held.length === 0) return;
    const gone = new Set<ObjectId>(c.objects);
    this.held = this.held
      .map((h) => ('objects' in h ? ({ ...h, objects: h.objects.filter((id) => !gone.has(id)) } as Command) : h))
      .filter((h) => !('objects' in h) || h.objects.length > 0);
  }

  /** Whether the command starts aggression: a hunt, or an order or a power aimed outside the AI's own ground. */
  private aggressive(c: Command): boolean {
    switch (c.type) {
      case 'hunt':
      case 'commandButtonHunt':
        return true;
      case 'move':
      case 'attackMove':
        return !this.ownGround(c.to);
      case 'attackObject':
        return !this.ownGroundOf(c.target);
      case 'enterAndCollide': // a Tick's latch onto a vehicle outside the own ground: the Tick blows up there (FI-6c-AI G)
        return c.kind === 'latch' && !this.ownGroundOf(c.target);
      case 'guardArea':
      case 'attackArea': {
        const poly = polygonNamed(this.ai.w, c.area);
        return poly === null || poly.length === 0 ? true : !this.ownGround(polygonCenter(poly).center);
      }
      case 'followPath':
        return !this.ownGround(this.pathEnd(c));
      case 'specialPower':
      case 'fireWeapon':
        if (c.pos !== undefined) return !this.ownGround(c.pos);
        if (c.target !== undefined) return !this.ownGroundOf(c.target);
        return false;
      default:
        return false;
    }
  }

  private ownGroundOf(id: ObjectId): boolean {
    const o = this.ai.w.get(id);
    return o !== undefined && this.ownGround(o.pos);
  }

  /** The end of the path a `followPath` order walks: from the waypoint nearest the middle of the units, to the last link. Null when it cannot be told. */
  private pathEnd(c: Extract<Command, { type: 'followPath' }>): Vec2 | null {
    let x = 0;
    let y = 0;
    let n = 0;
    for (const id of c.objects) {
      const o = this.ai.w.get(id);
      if (o === undefined) continue;
      x += o.pos.x;
      y += o.pos.y;
      n++;
    }
    if (n === 0) return null;
    const way = closestOnPath(this.ai.w, c.path, { x: x / n, y: y / n });
    if (way === undefined) return null;
    return walkPath(this.ai.w, way).at(-1) ?? null;
  }

  /** The AI's own ground: the base circle and each own structure, each with the margin. A spot that cannot be told is not own ground. */
  ownGround(pos: Vec2 | null): boolean {
    if (pos === null) return false;
    const b = this.ai.base;
    const rb = b.radius + OWN_GROUND_MARGIN;
    if (dist2(pos, b.center) <= rb * rb) return true;
    const r = OWN_GROUND_MARGIN * OWN_GROUND_MARGIN;
    const tv = this.ai.tv as typeof this.ai.tv | undefined; // not made yet between a load and the first update
    if (tv !== undefined) for (const o of tv.mine) if (isStructure(o) && dist2(pos, o.pos) <= r) return true;
    return false;
  }
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(NoRush);
