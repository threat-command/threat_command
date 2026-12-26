// Owner: WP-B (GLA milestone). `container.riderChange` (EA `RiderChangeContain`, RiderChangeContain.cpp, 495 LOC): the Combat Bike. A transport with one slot whose rider decides what the bike is: each of
// `Rider1..8` maps a rider template to a model condition (`RIDERn`), a weapon-set flag (`WEAPON_RIDERn`), an object status (`STATUS_RIDERn`), a command set and a locomotor set (`SET_SLUGGISH` for the
// Terrorist). The valid riders are exactly those rows (`isEquivalentTo`, so build variations count), a bike that has been scuttled takes none, and a new rider kicks the old one out at once.
//   - on enter: the rider's row is applied, the rider's veterancy moves to the bike, `riderChanged` is emitted;
//   - on exit (no replacement coming): the row is cleared, the veterancy moves back, and the empty bike scuttles: unselectable, the scuttle model condition (`ScuttleStatus`, stock `TOPPLED`), immobile
//     if it is standing, and `ScuttleDelay` later it is killed `unresistable` / `toppled` (it sinks, no explosion). A bike that dies takes its rider with it (destroyed, no death sequence).
//   - `InitialPayload` creates the first rider at build complete (the base container does that).
// `KILL_PILOT` on a bike is `pilot/killPilot.ts`'s: a moving bike is killed, a standing one is evacuated (this container's `evacuateInstantly`) and its rider killed. Spec: docs/components/rider-change.md.
// Deviations: a stealthed bike is not marked detected on a rider change (`StealthUpdate::markAsDetected`), and the selection hand-over is the client's.

import type { RiderRow } from '@threat-command/packs/sim';
import type { Component, ComponentFactory, HashWriter, RiderSlot, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { DAMAGE_UNRESISTABLE, makeDamageInfo } from '../combat/damage';
import { bodyOf, experienceOf, moduleKey } from '../combat/slots';
import { isEquivalentTemplate } from '../content/equivalent';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { OpenContain } from './open';
import type { RuntimeConfig } from './open';
import { persistClasses } from '../persist/registry';

/** The config after `convertUnits`: `scuttleDelayMs` is ticks. */
export type RiderChangeRuntimeConfig = RuntimeConfig & { riders: readonly RiderRow[]; scuttleDelayTicks: number; scuttleStatus: string };

const isDead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

export class RiderChangeContain extends OpenContain implements RiderSlot {
  /** The tick the bike was scuttled (EA `m_scuttledOnFrame`), or -1 (EA keeps 0 and cannot tell a scuttle at frame 0 apart). */
  private scuttledOn = -1;
  private scuttleKilled = false;
  /** True while a new rider is replacing the old one (EA `m_containing`): the old one leaving must not scuttle the bike. */
  private replacing = false;

  constructor(type: string, key: string, obj: SimObject, private readonly rcfg: RiderChangeRuntimeConfig, world: World) {
    super(type, key, 'transport', obj, rcfg, world);
    obj.slots.rider = this;
  }

  /** The unit riding now, or null (the scenario `rider` check and the client read it). */
  rider(): number | null {
    return this.list[0] ?? null;
  }

  private rowFor(rider: SimObject): RiderRow | undefined {
    return this.rcfg.riders.find((row) => isEquivalentTemplate(this.world.content, row.template, rider.template.id));
  }

  /** EA `RiderChangeContain::isValidContainerFor`: capacity is not checked (the new rider kicks the old one out); only a listed rider; never a scuttled bike. */
  protected override valid(rider: SimObject, _checkCapacity: boolean): boolean {
    if (this.scuttledOn >= 0) return false;
    if (!super.valid(rider, false)) return false;
    return this.rowFor(rider) !== undefined;
  }

  protected override beforeAdd(_rider: SimObject): void {
    if (this.list.length === 0) return;
    // EA `onContaining`: "Remove our existing rider" (`aiEvacuateInstantly`); the one being added is not yet "contained by" the bike, so only the old one goes
    this.replacing = true;
    for (const old of this.riders) this.release(old);
    this.replacing = false;
  }

  protected override afterAdd(rider: SimObject): void {
    const me = this.obj;
    const row = this.rowFor(rider);
    if (row !== undefined) {
      setCondition(me.conditions, row.modelCondition);
      me.slots.weapons?.setWeaponSetCondition(row.weaponSetFlag, true);
      setStatus(me.status, row.status);
      me.commandSet = row.commandSet ?? me.template.commandSet;
      me.slots.locomotion?.useSet(row.locomotorSet);
      // "Transfer experience from the rider to the bike": the bike takes the rider's level and the rider starts over
      const riderXp = experienceOf(rider);
      const bikeXp = experienceOf(me);
      if (riderXp !== undefined && bikeXp !== undefined) {
        bikeXp.setLevel(riderXp.level);
        riderXp.setLevel('regular');
        riderXp.value = 0;
      }
    }
    this.world.emit({ type: 'riderChanged', id: me.id, rider: rider.id });
  }

  protected override afterRelease(rider: SimObject): void {
    const world = this.world;
    const me = this.obj;
    // "Note if the bike dies, the rider dies too."
    if (isDead(me)) {
      world.destroy(rider.id);
      return;
    }
    const row = this.rowFor(rider);
    if (row !== undefined) {
      setCondition(me.conditions, row.modelCondition, false);
      setCondition(me.conditions, 'door1Closing', false);
      me.slots.weapons?.setWeaponSetCondition(row.weaponSetFlag, false);
      setStatus(me.status, row.status, false);
      const riderXp = experienceOf(rider);
      const bikeXp = experienceOf(me);
      if (riderXp !== undefined && bikeXp !== undefined) {
        riderXp.setLevel(bikeXp.level);
        bikeXp.setLevel('regular');
        bikeXp.value = 0;
      }
    }
    if (!this.replacing) {
      // "Finally, scuttle the bike so nobody else can use it!"
      this.scuttledOn = world.tick;
      setStatus(me.status, 'unselectable');
      setCondition(me.conditions, this.rcfg.scuttleStatus);
      const state = me.slots.locomotion?.state();
      if (state !== 'moving' && state !== 'waitingForPath') setStatus(me.status, 'immobile');
      world.wake(me, this);
      world.emit({ type: 'riderChanged', id: me.id, rider: null });
    }
  }

  /** EA `isExitBusy`: a bike never makes its rider wait. */
  override isExitBusy(): boolean {
    return false;
  }

  override update(ctx: UpdateContext): Sleep {
    if (this.scuttledOn >= 0 && !this.scuttleKilled && ctx.tick >= this.scuttledOn + this.rcfg.scuttleDelayTicks) {
      // "kill the bike in a way that will cause it to sink into the ground without any real destruction": unresistable, TOPPLED
      this.scuttleKilled = true;
      const body = bodyOf(this.obj);
      if (body !== undefined && !isDead(this.obj)) {
        body.attemptDamage(makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: 'toppled', amount: body.health > 0 ? body.health : 1 }));
      }
    }
    const sleep = super.update(ctx);
    return this.scuttledOn >= 0 && !this.scuttleKilled ? 1 : sleep;
  }

  override writeHash(h: HashWriter): void {
    super.writeHash(h);
    if (this.scuttledOn >= 0) {
      h.f64(this.scuttledOn);
      h.bool(this.scuttleKilled);
    }
  }
}

const riderChangeFactory: ComponentFactory = {
  type: 'container.riderChange',
  phase: 'final',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const c = new RiderChangeContain('container.riderChange', moduleKey(obj, ctx, 'container.riderChange'), obj, config as RiderChangeRuntimeConfig, ctx.world);
    obj.slots.contain = c;
    return c;
  },
};

export const riderChangeFactories: readonly ComponentFactory[] = [riderChangeFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(RiderChangeContain);
