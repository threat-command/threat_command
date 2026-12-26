// Owner: 2050 (FI-7 A3, docs/components/recall-units.md). `power.recallUnits`: Argent's Recall. A special power with no cursor: the button (option `needSelection:<max>`) sends the player's selection as
// `PowerTarget.objs`, and up to `maxUnits` of those units are put down around the nearest own Command Hub (`teleportTo`, spatial/teleport.ts, the move the Wraith's Blink shares).
//
// The verdict is `targetVerdict`, which `powerTargetVerdict` asks for the control bar, the sim and the AI alike, after the button has checked the list's shape (`selectionVerdict` in
// commands/availability.ts). The list arrives from replays and the network, so this module checks it again before it looks any id up. It refuses (`invalidTarget`) when:
//   - the caster is not free (dead, under construction, disabled, contained);
//   - `objs` is not an array of 1 to `maxUnits` distinct safe non-negative integers;
//   - any id is not an own, alive, finished, uncontained ground unit or infantry (an enemy's, an ally's, a structure, an aircraft, a unit riding inside something, an id that names nothing);
//   - no own finished `hubTemplate` stands, or not even the first unit has a free point to stand on.
// A refused press starts nothing and spends nothing (the kernel starts the reload only on a trigger).
//
// Each unit goes to the nearest hub to where it stands now (squared distance, the lower id on a tie), at the first free standing point within `spread` of that hub's exit (its centre when it has no
// exit), found with `findPositionAround` at a fixed start angle. The units go in list order, so a unit that takes a spot is seen by the next search. A unit with no room left stays where it is.
//
// No random draw. The component keeps no state; the reload is the power slot's.

import type { RecallUnitsConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, PowerSource, PowerTarget, SimObject, Sleep, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { hasStatus } from '../core/status';
import { groundHeight } from '../ocl/runtime';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { exitOf } from '../production/runtime';
import { findPositionAround } from '../spatial/findPosition';
import { teleportTo } from '../spatial/teleport';
import { moduleKey } from './slots';

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || (o.slots.body?.health ?? 0) <= 0;
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

/** A unit Recall may move: an own, alive, finished, uncontained ground unit or infantry. */
function recallable(o: SimObject, owner: number): boolean {
  if (o.owner !== owner || dead(o) || hasStatus(o.status, 'underConstruction') || o.containedBy !== null || o.layer !== 'ground') return false;
  const kinds = o.template.kinds;
  return (kinds.includes('infantry') || kinds.includes('vehicle')) && !kinds.includes('aircraft') && !kinds.includes('structure');
}

export class RecallUnits implements Component, SpecialPowerUpdate {
  readonly type = 'power.recallUnits';

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: RecallUnitsConfig, private readonly world: World) {}

  /** A checkpoint load runs this on the rebuilt object: the power is registered again. */
  onCreate(_ctx: Ctx): void {
    if (this.cfg.specialPower === null) return;
    const power = this.cfg.specialPower;
    this.world.powers.register(this.obj, power, { initiate: (t: PowerTarget, _s: PowerSource) => this.initiate(power, t) }, {
      startsAttack: false, startsPaused: this.cfg.startsPaused, scriptOnly: this.cfg.scriptedSpecialPowerOnly, locked: false,
    });
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The id list as a list of distinct safe non-negative integers of the allowed length, or null. Nothing is looked up. */
  private idsOf(target: PowerTarget): number[] | null {
    const objs: unknown = target.objs;
    if (!Array.isArray(objs) || objs.length < 1 || objs.length > this.cfg.maxUnits) return null;
    const seen = new Set<number>();
    for (const id of objs as unknown[]) {
      if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 0 || seen.has(id)) return null;
      seen.add(id);
    }
    return objs as number[];
  }

  /** The own finished hubs, in ascending id order. */
  private hubs(): SimObject[] {
    const out: SimObject[] = [];
    for (const o of this.world.objects()) {
      if (o.owner === this.obj.owner && o.template.id === this.cfg.hubTemplate && !dead(o) && !hasStatus(o.status, 'underConstruction')) out.push(o);
    }
    return out.sort((a, b) => a.id - b.id);
  }

  /** The nearest of `hubs` to `unit` (squared distance, the lower id on a tie, which the ascending order gives). */
  private nearest(unit: SimObject, hubs: readonly SimObject[]): SimObject | null {
    let best: SimObject | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const h of hubs) {
      const dx = h.pos.x - unit.pos.x;
      const dy = h.pos.y - unit.pos.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) { best = h; bestD = d; }
    }
    return best;
  }

  /** The first free standing point for `unit` around `hub`'s exit, or null. */
  private spotFor(unit: SimObject, hub: SimObject): Vec3 | null {
    const exit = exitOf(hub);
    const at = exit === undefined ? hub.pos : exit.createPoint();
    const centre = { x: at.x, y: at.y, z: groundHeight(this.world, at.x, at.y) };
    return findPositionAround(this.world, centre, { minRadius: 0, maxRadius: this.cfg.spread, startAngle: 0, ignore: unit.id, probe: unit.geometry });
  }

  /** The units to move, in list order, or null when the press is refused for the caster, the list or a unit (never a spot). */
  private unitsOf(target: PowerTarget): SimObject[] | null {
    const { obj, world } = this;
    if (dead(obj) || hasStatus(obj.status, 'underConstruction') || isDisabled(obj) || obj.containedBy !== null) return null;
    const ids = this.idsOf(target);
    if (ids === null) return null;
    const units: SimObject[] = [];
    for (const id of ids) {
      const u = world.get(id);
      if (u === undefined || !recallable(u, obj.owner)) return null;
      units.push(u);
    }
    return units;
  }

  targetVerdict(_power: string, target: PowerTarget): CommandRejectReason | null {
    const units = this.unitsOf(target);
    if (units === null) return 'invalidTarget';
    const hubs = this.hubs();
    const hub = this.nearest(units[0] as SimObject, hubs);
    if (hub === null || this.spotFor(units[0] as SimObject, hub) === null) return 'invalidTarget';
    return null;
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    const units = this.unitsOf(target) as SimObject[];
    const hubs = this.hubs();
    for (const u of units) {
      const hub = this.nearest(u, hubs) as SimObject;
      const spot = this.spotFor(u, hub);
      if (spot === null) continue; // no room left: this one stays where it is
      teleportTo(this.world, u, spot);
    }
    return true;
  }

  update(): Sleep { return SLEEP_FOREVER; }

  onDie(_ctx: Ctx, _info: DeathInfo): void { /* nothing to undo */ }

  writeHash(_h: HashWriter): void { /* stateless */ }
}

export const recallUnitsFactory: ComponentFactory = {
  type: 'power.recallUnits',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const c = new RecallUnits(moduleKey(obj, ctx, 'power.recallUnits'), obj, config as RecallUnitsConfig, ctx.world);
    addSpecialPowerUpdate(obj, c);
    return c;
  },
};

export const recallUnitsFactories: readonly ComponentFactory[] = [recallUnitsFactory];

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). It has no state of its own; the power is registered again by onCreate.
persistClasses(RecallUnits);
