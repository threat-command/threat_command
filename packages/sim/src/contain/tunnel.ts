// Owner: WP-B (GLA milestone). `container.tunnel` (EA `TunnelContain`, TunnelContain.cpp, 552 LOC): a contain that delegates to its owner's tunnel network (`player/tunnels.ts`, EA `TunnelTracker`). The
// network holds ONE shared contain list and ONE capacity (`gameData.maxTunnelCapacity`) for all of the player's tunnels; a unit goes in at any tunnel and comes out at the tunnel it is ordered out of.
//   - `isValidContainerFor`: the tracker's verdict (an aircraft never; with the capacity checked, room in the SHARED list) and not an enemy of the owner.
//   - the tunnel registers with the network when the building completes (EA `onObjectCreated`, so the Sneak Attack's tunnel, which skips construction, joins too), and leaves it on death, sale and capture.
//   - every tunnel's update heals the network (`TunnelTracker::healObjects(TimeForFullHeal)`), so with N tunnels standing the sliver is applied N times a tick (EA does the same: each module's `update` calls it).
//   - selling the LAST tunnel puts everyone out first (the Palace and Bunker rule), then unregisters; dying with passengers in the last tunnel is the tracker's cave-in.
// Deviations: stealth riders are not exposed on exit (`exposeStealthUnits`; the stealth module has no such call yet), the tracker's nemesis (a tunnel defender's target memory) is not ported, and a tunnel
// removed by `World.destroy` with neither death nor sale is not noticed (no stock path does that). Spec: docs/components/tunnel-contain.md.

import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, PlayerIndex, PlayerTunnels, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { moduleKey } from '../combat/slots';
import { hasStatus, setCondition } from '../core/status';
import { placeObject } from '../ocl/runtime';
import { enteringTarget as enteringOf } from './enter';
import { exitBehaviourFactory } from './exit';
import { toWorld } from './open';
import type { ContainCoreRuntimeConfig, ContainMode, OpenContainSlot } from './types';
import { persistClasses } from '../persist/registry';

export type ContainTunnelRuntimeConfig = ContainCoreRuntimeConfig & { timeForFullHealTicks: number };

const isDead = (o: SimObject): boolean => hasStatus(o.status, 'dying') || hasStatus(o.status, 'destroyed');

export class TunnelContain implements Component, OpenContainSlot {
  readonly type = 'container.tunnel';
  readonly mode: ContainMode = 'tunnel';
  /** True while this tunnel is on its owner's network (EA `m_isCurrentlyRegistered`). */
  private registered = false;
  /** The player whose network it is registered with (a capture moves it). */
  private network: PlayerIndex;
  private frameExitNotBusy = 0;
  private whichExitPath = 1;
  private doorCloseCountdown = 0;
  /** Riders that want in or out (EA `m_objectEnterExitInfo`): id -> 1 enter, 2 exit. */
  private readonly wanting = new Map<ObjectId, 1 | 2>();

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: ContainTunnelRuntimeConfig, private readonly world: World) {
    this.network = obj.owner;
  }

  private tracker(player: PlayerIndex = this.obj.owner): PlayerTunnels {
    return (this.world.players[player] as World['players'][number]).tunnels;
  }

  // ---- ContainSlot: the network's list and capacity ----

  capacity(): number {
    return this.tracker().capacity();
  }

  used(): number {
    return this.tracker().used();
  }

  passengers(): readonly ObjectId[] {
    return this.tracker().contained();
  }

  holds(rider: SimObject): boolean {
    return this.tracker().containedSince(rider.id) !== undefined;
  }

  isOverlordStyle(): boolean {
    return false;
  }

  hasObjectsWaiting(): boolean {
    return this.wanting.size > 0;
  }

  passengersAllowedToFire(): boolean {
    return false;
  }

  setPassengersAllowedToFire(): void {}

  passengerMayFire(): boolean {
    return false;
  }

  /** EA `TunnelContain::isValidContainerFor` -> `TunnelTracker::isValidContainerFor`; an enemy of the owner is refused too (the control bar never offers it). */
  canContain(rider: SimObject): boolean {
    return this.valid(rider, true);
  }

  private valid(rider: SimObject, checkCapacity: boolean): boolean {
    if (rider === this.obj || isDead(rider) || rider.containedBy !== null) return false;
    if (this.world.relationship(rider.owner, this.obj.owner) === 'enemies') return false;
    return this.tracker().isValidContainerFor(rider, checkCapacity);
  }

  add(rider: SimObject): boolean {
    if (!this.valid(rider, true)) return false;
    const world = this.world;
    const me = this.obj;
    if (!this.tracker().add(rider, world.tick)) return false;
    // EA `OpenContain::addToContain` with an enclosing container: out of the world, at the tunnel, held; "entered by" is this tunnel
    rider.containedBy = me.id;
    world.services.partition.remove(rider);
    rider.pos.x = me.pos.x;
    rider.pos.y = me.pos.y;
    rider.pos.z = me.pos.z;
    rider.slots.locomotion?.clearGoal();
    rider.slots.physics?.scrub();
    world.setDisabled(rider, 'held', true);
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, me.id);
    world.emit({ type: 'contained', container: me.id, passenger: rider.id });
    this.wakeNetwork();
    return true;
  }

  remove(rider: SimObject, exitPos?: { x: number; y: number }): void {
    if (!this.release(rider)) return;
    if (exitPos !== undefined) placeObject(this.world, rider, exitPos.x, exitPos.y, rider.pos.z);
  }

  /** EA `TunnelContain::removeFromContain` + `onRemoving`: the rider leaves the SHARED list and stands at THIS tunnel. False when it was not inside. */
  private release(rider: SimObject): boolean {
    const world = this.world;
    const me = this.obj;
    if (!this.holds(rider)) return false;
    this.tracker().remove(rider.id);
    rider.containedBy = null;
    rider.layer = me.layer;
    rider.pos.x = me.pos.x;
    rider.pos.y = me.pos.y;
    rider.pos.z = me.pos.z;
    world.services.partition.insert(rider);
    world.setDisabled(rider, 'held', false);
    const bone = this.cfg.exitBone;
    if (bone !== null) {
      const p = toWorld(me, bone);
      placeObject(world, rider, p.x, p.y, p.z);
    }
    this.frameExitNotBusy = world.tick + this.cfg.exitDelayTicks;
    for (const c of rider.components) c.onContained?.({ tick: world.tick, world, self: rider }, null);
    world.emit({ type: 'released', container: me.id, passenger: rider.id });
    return true;
  }

  // ---- leaving: the tunnel ordered is the one they come out of ----

  private riders(): SimObject[] {
    const out: SimObject[] = [];
    for (const id of this.tracker().contained()) {
      const o = this.world.get(id);
      if (o !== undefined) out.push(o);
    }
    return out;
  }

  /** EA `orderAllPassengersToExit`: the whole network is told to come out HERE (riders without AI cannot be ordered and stay). */
  evacuate(): void {
    for (const rider of this.riders()) this.orderExit(rider);
  }

  evacuateInstantly(): void {
    for (const rider of this.riders()) this.release(rider);
  }

  private orderExit(rider: SimObject): void {
    if (rider.slots.ai === undefined || !this.holds(rider)) return;
    rider.slots.ai.run(exitBehaviourFactory(rider, this.world, { target: this.obj.id }), 'ai');
  }

  exitOne(rider: SimObject): void {
    this.orderExit(rider);
  }

  isExitBusy(): boolean {
    return this.world.tick < this.frameExitNotBusy;
  }

  isFreeToExit(): boolean {
    return true;
  }

  /** EA `exitObjectViaDoor` (OpenContain.cpp:939-1053): out, onto the next exit path's start, and on to its end. */
  exitObjectViaDoor(rider: SimObject): void {
    if (!this.release(rider)) return;
    const world = this.world;
    const me = this.obj;
    this.doorCloseCountdown = this.cfg.doorOpenTimeTicks;
    if (this.doorCloseCountdown > 0) {
      setCondition(me.conditions, 'door1Closing', false);
      setCondition(me.conditions, 'door1Opening');
      world.wake(me, this);
    }
    const n = this.cfg.numberOfExitPaths;
    if (n <= 0) return;
    const path = this.cfg.exitPaths[(n > 1 ? this.whichExitPath : 1) - 1];
    if (n > 1) this.whichExitPath = (this.whichExitPath % n) + 1;
    const start = toWorld(me, path?.start ?? null);
    const end = toWorld(me, path?.end ?? null);
    rider.yaw = me.yaw;
    rider.layer = me.layer;
    placeObject(world, rider, start.x, start.y, start.z);
    rider.slots.ai?.followPath([{ x: end.x, y: end.y }, { x: end.x, y: end.y }], 'ai');
  }

  setWanting(rider: SimObject, wants: 'enter' | 'exit' | null): void {
    if (wants === null) this.wanting.delete(rider.id);
    else this.wanting.set(rider.id, wants === 'enter' ? 1 : 2);
    if (wants !== null) this.world.wake(this.obj, this);
  }

  // ---- collide: the other half of entering ----

  onCollide(_ctx: Ctx, other: SimObject): void {
    if (other.slots.ai === undefined || enteringOf(other) !== this.obj.id) return;
    this.add(other);
  }

  // ---- life cycle: the network registration ----

  /** EA `onObjectCreated`: the tunnel joins the network once, when it is finished. */
  onBuildComplete(): void {
    if (this.registered) return;
    this.network = this.obj.owner;
    this.tracker().onCreated(this.obj);
    this.registered = true;
  }

  /** EA `TunnelContain::onDie`: leaving the network (the last one standing is the cave-in). */
  onDie(): void {
    this.unregister();
  }

  /** EA `onSelling`: the last tunnel puts everyone out FIRST, so the unregistering is no cave-in. */
  onSold(): void {
    if (!this.registered) return;
    if (this.tracker(this.network).tunnelIds().length === 1) this.evacuateInstantly();
    this.unregister();
  }

  /** EA `onCapture`: the tunnel moves from the old owner's network to the new one's. */
  onOwnerChanged(_ctx: Ctx, from: PlayerIndex, to: PlayerIndex): void {
    if (!this.registered) return;
    this.tracker(from).onDestroyed(this.obj);
    this.tracker(to).onCreated(this.obj);
    this.network = to;
  }

  private unregister(): void {
    if (!this.registered) return;
    this.registered = false;
    this.tracker(this.network).onDestroyed(this.obj);
  }

  /** The tunnels of the network, so an arrival wakes them all (each one heals the network on its own update). */
  private wakeNetwork(): void {
    const world = this.world;
    for (const id of this.tracker().tunnelIds()) {
      const t = world.get(id);
      const mod = t?.components.find((c): c is TunnelContain => c instanceof TunnelContain);
      if (t !== undefined && mod !== undefined) world.wake(t, mod);
    }
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    const tracker = this.tracker();
    // passengers that went away inside leave the shared list
    for (const id of [...tracker.contained()]) {
      const o = world.get(id);
      if (o === undefined || hasStatus(o.status, 'destroyed')) tracker.remove(id);
    }
    for (const id of [...this.wanting.keys()]) {
      const w = world.get(id);
      if (w === undefined || isDead(w)) this.wanting.delete(id);
    }
    // EA `update`: "extending functionality to heal the units within the tunnel system"
    if (this.registered) tracker.heal(this.cfg.timeForFullHealTicks);
    if (this.doorCloseCountdown > 0) {
      this.doorCloseCountdown--;
      if (this.doorCloseCountdown === 0) {
        setCondition(me.conditions, 'door1Opening', false);
        setCondition(me.conditions, 'door1Closing');
      }
    }
    const busy = tracker.used() > 0 || this.wanting.size > 0 || this.doorCloseCountdown > 0;
    return busy ? 1 : SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.bool(this.registered);
    h.u8(this.network);
    h.f64(this.frameExitNotBusy);
    h.u32(this.whichExitPath);
    h.u32(this.doorCloseCountdown);
    const ids = [...this.wanting.keys()].sort((a, b) => a - b);
    h.u32(ids.length);
    for (const id of ids) {
      h.u32(id);
      h.u8(this.wanting.get(id) as number);
    }
  }
}

const tunnelFactory: ComponentFactory = {
  type: 'container.tunnel',
  phase: 'final',
  status: 'ported',
  disabledTypesToProcess: ['held'],
  create(obj, config, ctx): Component {
    const c = new TunnelContain(moduleKey(obj, ctx, 'container.tunnel'), obj, config as ContainTunnelRuntimeConfig, ctx.world);
    obj.slots.contain = c;
    return c;
  },
};

export const tunnelFactories: readonly ComponentFactory[] = [tunnelFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(TunnelContain);
