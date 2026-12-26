// Owner: 2050 (FI-6c-8, docs/components/latch.md). `latch`: the Fray Tick's attack. Spec: docs/components/latch.md.
//
// A Tick ordered onto an enemy ground vehicle (the enter-collide kind `latch`, command `enterAndCollide`, button `latchOnto`) clamps on at contact and rides inside it: hidden as the Hijacker and the
// Tap are (statuses `noCollisions` and `masked`, out of the partition, so no weapon and no scan can pick it), but still selectable by its owner (no `unselectable`), following the vehicle's place
// every tick. The vehicle is disabled (`hacked`, a Faraday-immune type) until the Tick lets go. The Tick lets go by blowing up, and it blows up (1) when its owner presses Detonate (the no-target
// special power `specialPower`), (2) by itself `seconds` after the clamp, or (3) when the vehicle dies. The blow is the Tick's death weapon (`death.fireWeapon`, required status `masked`, so only a
// latched Tick has one): it fires where the Tick is, which is the vehicle's place. A Tick that is not latched has no attack at all.
//
// Refused (`invalidTarget`, the same verdict for the cursor, the order, the contact and the AI): a target that is not an enemy ground vehicle (a structure, an aircraft, a boat, a unit under
// construction or one inside a container), one that already carries a Tick, one that stands in its owner's Faraday field (`inFaradayField`), and any target when this Tick is already latched.
// A vehicle that passes to the Tick's side while it holds lets the Tick off alive beside it.
//
// Reuse (6c-9, the Razor's launch): `latchOnto(target)` is the one entry that puts a Tick on a vehicle, with the verdict `refusal`. A Razor throws its Tick (`launchPassenger`) and calls
// `armLanding`: while the Tick's jet pack flies, the latch waits; at touchdown it latches onto the nearest enemy ground vehicle whose body is within `landRange` of the Tick (the same verdict
// decides who may be latched), or it lands free. "Within" is measured from the Tick's place to the vehicle's bounding circle, so a Tick landed against a vehicle's edge counts.
//
// State, saved and hashed only while latched or thrown: `vehicle` (the vehicle's id, 0 when free), `until` (the tick it blows by itself) and `thrown` (in the air from a launch). The Tick updates every
// tick while latched or thrown and sleeps when free, so a checkpoint taken inside the hold or the flight restores to the same hashes. The vehicle's disable is a timed `hacked` entry that ends at
// `until`, so the disable and the Tick's own end agree. No random draw.

import type { LatchConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, Ctx, DeathInfo, HashWriter, ObjectId, PowerTarget, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { inFaradayField } from '../combat/aura';
import { DAMAGE_UNRESISTABLE, DEATH_NORMAL, makeDamageInfo } from '../combat/damage';
import { disableUntil, disablesOf } from '../combat/timedDisable';
import { moduleKey } from '../combat/slots';
import { hasStatus, setStatus } from '../core/status';
import { jetPackOf } from '../jetPack';
import { attachInfiltrate } from '../infiltrate/slot';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { IDLE_AI } from '../specialAbility/busy';

/** The statuses of a latched Tick: out of every scan and every weapon's reach, no body in the world. It stays selectable (its owner's snapshot still holds it). */
const HIDDEN = ['noCollisions', 'masked'] as const;
/** The disabled type the vehicle carries: one of the types the Faraday field keeps off (`FARADAY_IMMUNE` in core/world.ts), so a vehicle in a field is refused rather than silently unaffected. */
const HOLD_TYPE = 'hacked';

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'sold');

/** The latch component of an object, or undefined. */
export function latchOf(o: SimObject): LatchBody | undefined {
  return o.components.find((c): c is LatchBody => c.type === 'latch');
}

/** The bounding circle of an object, so a let-go point clears it. */
function reach(o: SimObject): number {
  const g = o.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

export class LatchBody implements Component, SpecialPowerUpdate {
  readonly type = 'latch';
  /** The vehicle the Tick holds, or 0 when it is free. */
  vehicle: ObjectId = 0;
  /** The tick the Tick blows by itself (and the vehicle's timed disable ends); 0 when free. */
  until = 0;
  /** Thrown by a Razor's launch and not yet landed (6c-9): the latch waits for the jet pack to touch down, then settles (`settle`). */
  thrown = false;
  private world: World | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: LatchConfig) {}

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
    attachInfiltrate(this.obj, {
      kind: 'latch',
      validate: (target) => this.refusal(target),
      execute: (target) => this.latchOnto(target),
    });
  }

  /** Whether the Tick holds a vehicle now. */
  latched(): boolean {
    return this.vehicle !== 0;
  }

  /** The refusal for latching onto `target`, or null (the same verdict for the order, the cursor, the contact and the AI). */
  refusal(target: SimObject): CommandRejectReason | null {
    const world = this.world as World;
    const me = this.obj;
    if (this.vehicle !== 0 || gone(me) || me.containedBy !== null) return 'invalidTarget';
    if (target === me || gone(target) || hasStatus(target.status, 'underConstruction') || target.containedBy !== null) return 'invalidTarget';
    const kinds = target.template.kinds;
    if (!kinds.includes('vehicle') || kinds.includes('aircraft') || kinds.includes('boat') || kinds.includes('structure')) return 'invalidTarget';
    if (world.relationship(me.owner, target.owner) !== 'enemies') return 'invalidTarget';
    if (inFaradayField(world, target)) return 'invalidTarget'; // a vehicle in its owner's Faraday field takes no new disable of this type
    for (const o of world.objects()) {
      const l = latchOf(o);
      if (l !== undefined && l.vehicle === target.id && !gone(o)) return 'invalidTarget'; // one Tick to a vehicle
    }
    return null;
  }

  /** A Razor has thrown this Tick (6c-9, `launchPassenger`): the flight is under way, and the latch settles when it lands. */
  armLanding(world: World): void {
    this.thrown = true;
    world.wake(this.obj, this);
  }

  /** The landing of a thrown Tick: it latches onto the nearest enemy ground vehicle within `landRange` (ties to the lower id; a vehicle the verdict refuses is passed over), or lands free. */
  private settle(world: World): void {
    const me = this.obj;
    let best: SimObject | undefined;
    let bestD = Infinity;
    for (const o of world.objects()) {
      const dx = o.pos.x - me.pos.x;
      const dy = o.pos.y - me.pos.y;
      const d2 = dx * dx + dy * dy;
      const r = this.cfg.landRange + reach(o);
      if (d2 > r * r || d2 >= bestD || this.refusal(o) !== null) continue;
      best = o;
      bestD = d2;
    }
    if (best !== undefined) this.latchOnto(best);
  }

  /** The clamp: the Tick goes onto `target` (the contact of the order, or the landing of a thrown Tick). False when the verdict refuses. */
  latchOnto(target: SimObject): boolean {
    if (this.refusal(target) !== null) return false;
    const world = this.world as World;
    const me = this.obj;
    this.vehicle = target.id;
    this.until = world.tick + Math.max(1, Math.round(this.cfg.seconds * TICKS_PER_SECOND));
    for (const s of HIDDEN) setStatus(me.status, s);
    me.slots.ai?.run(IDLE_AI, 'ai'); // "By setting him to idle, we will prevent him from entering the target after this gets called."
    me.slots.locomotion?.clearGoal();
    world.services.partition.remove(me);
    this.follow(target);
    disableUntil(world, target, HOLD_TYPE, this.until);
    world.wake(me, this);
    return true;
  }

  private follow(target: SimObject): void {
    const me = this.obj;
    me.pos.x = target.pos.x;
    me.pos.y = target.pos.y;
    me.pos.z = target.pos.z;
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    if (this.thrown) {
      if (!gone(me) && jetPackOf(me)?.flying() === true) return 1; // in the air: the flight decides when it lands
      this.thrown = false;
      if (!gone(me)) this.settle(world);
    }
    if (this.vehicle === 0) return SLEEP_FOREVER;
    if (gone(me)) return SLEEP_FOREVER;
    const target = world.get(this.vehicle);
    if (target === undefined || gone(target)) {
      this.blow(world); // the vehicle died: the Tick goes with it, where it was
      return SLEEP_FOREVER;
    }
    if (world.relationship(me.owner, target.owner) !== 'enemies') {
      this.letGo(world, target); // the vehicle passed to the Tick's side: off alive
      return SLEEP_FOREVER;
    }
    this.follow(target);
    if (me.slots.ai !== undefined && me.slots.ai.goal().kind !== 'idle') me.slots.ai.run(IDLE_AI, 'ai'); // an order to a latched Tick does nothing: it holds
    if (world.tick >= this.until) {
      this.blow(world);
      return SLEEP_FOREVER;
    }
    return 1;
  }

  /** Ends the hold: the vehicle's disable goes (unless a later one of the same type stands), the record empties. */
  private release(world: World): void {
    const target = world.get(this.vehicle);
    if (target !== undefined && disablesOf(world)?.untilOf(target.id, HOLD_TYPE) === this.until) disablesOf(world)?.clear(world, target, HOLD_TYPE);
    this.vehicle = 0;
    this.until = 0;
  }

  /** The Tick blows: the hold ends and the Tick dies, so its death weapon (`death.fireWeapon`, required status `masked`) fires at the vehicle's place. */
  blow(world: World): void {
    const me = this.obj;
    this.release(world);
    if (gone(me)) return;
    world.kill(me.id, { damage: makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_NORMAL, amount: 0 }), killer: null });
  }

  /** The Tick lets go alive beside `target` (the vehicle changed sides). */
  private letGo(world: World, target: SimObject): void {
    const me = this.obj;
    this.release(world);
    for (const s of HIDDEN) setStatus(me.status, s, false);
    me.pos.x = target.pos.x + reach(target) + 10;
    me.pos.y = target.pos.y;
    world.services.partition.update(me);
  }

  // ---- Detonate: the no-target special power ----

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** Detonate is for a latched Tick only (the verdict the control bar, the sim and the AI share). */
  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    return this.vehicle !== 0 && !gone(this.obj) ? null : 'invalidTarget';
  }

  initiate(power: string, target: PowerTarget): boolean {
    if (this.targetVerdict(power, target) !== null) return false;
    this.blow(this.world as World);
    return true;
  }

  onDie(ctx: Ctx, _info: DeathInfo): void {
    this.thrown = false;
    if (this.vehicle !== 0) this.release(ctx.world); // a Tick that dies by any other road still lets the vehicle go
  }

  writeHash(h: HashWriter): void {
    if (this.thrown) h.u8(1); // in the air: a thrown Tick is never latched, so this byte and the held record below never meet
    if (this.vehicle === 0) return;
    h.u32(this.vehicle);
    h.u32(this.until);
  }
}

export const latchFactory: ComponentFactory = {
  type: 'latch',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    const body = new LatchBody(moduleKey(obj, ctx, 'latch'), obj, config as LatchConfig);
    addSpecialPowerUpdate(obj, body);
    return body;
  },
  // runs under the `held` flag a launch sets while the Tick flies (the jet pack's own rule); a Tick held that way still lands and settles
  disabledTypesToProcess: 'all',
};

export const latchFactories: readonly ComponentFactory[] = [latchFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(LatchBody);
