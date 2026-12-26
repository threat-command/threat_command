// The special-power kernel (Milestone 6b phase 0, decision M6b-D1; docs/components/special-powers.md). REAL code: every power module type of WP-A, B and C registers a
// `PowerSlot` here and does its effect in `PowerModuleHooks.initiate`; the timers, the shared-synced tables, the pause and the science wake-up are this file's, ported
// from EA word for word:
//   - `SpecialPowerModule.cpp`: the constructor (a module on a finished object starts recharging unless its timer is shared-synced; `StartsPaused` pauses it),
//     `onSpecialPowerCreation`, `isReady`, `getPercentReady`, `startPowerRecharge`, `triggerSpecialPower`, `pauseCountdown`, `getReadyFrame`, `setReadyFrame`;
//   - `Player.cpp`: the shared-synced table (`resetOrStartSpecialPowerReadyFrame`, `getOrStartSpecialPowerReadyFrame`, `expressSpecialPowerReadyFrame`), the science
//     wake-up in `addScience`, `findMostReadyShortcutSpecialPowerOfType`.
// Two EA behaviours that look like bugs are kept: a shared-synced power is ready by the player's table whatever a module's pause count says, and the first
// `resetOrStart` of a power with no table entry makes it ready NOW (the entry is added at `now`, not `now + reload`).
// State is hashed in (object id, registration order) and (player, power) order; a world with no module and no table entry writes no bytes at all.
// Pure: it reads the world through the contract and emits events; the wall clock and the host are never touched.

import type {
  DisabledType, HashWriter, ObjectId, PlayerIndex, PowerModuleHooks, PowerRegisterOptions, PowerService, PowerSlot, PowerSource, PowerTarget, PowerTimerView, SimObject,
  SpecialPowerDef, Vec2, World,
} from '../contracts';
import { CONSTRUCTION_COMPLETE } from '../contracts';
import { hasStatus } from '../core/status';
import { createViewObject } from './viewObject';
import { disabledMask } from '@threat-command/packs/sim';
import { persistClasses } from '../persist/registry';

const f32 = Math.fround;
/** EA `UINT_MAX - 10`: a disabled source is the last resort of the shortcut search. */
const LAST_RESORT = 4294967285;

const UNDERPOWERED_MASK = disabledMask(['underpowered']);
const isDisabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;
const isDown = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

class Slot implements PowerSlot {
  availableTick = 0;
  pausedCount = 0;
  pausedOnTick = 0;
  pausedPercent = 0;
  /** Set by `onSpecialPowerCreation` (and by the constructor of a shared-synced public-timer power): the module counts for the public timer list. */
  activated = false;
  /**
   * `InGameUI::addSuperweapon` (InGameUI.cpp:583) decides it once, when the module first joins the list: the power needs a science its owner does not hold yet. The draw skips such a
   * row (:3537) and nothing clears the flag when the science comes later (`findSWInfo` finds the row and the second add returns); only a module made after the science shows.
   */
  hiddenByScience = false;
  /** The readiness the last `step` saw, for the one-shot `specialPowerReady` event. */
  wasReady = false;
  /** Engine extension (the 2050 hack uplink): waiting for `unlock`. A locked slot is never ready, is not activated by `onSpecialPowerCreation`, and refuses `initiate`. */
  locked = false;
  readonly startsAttack: boolean;
  readonly scriptOnly: boolean;
  private readonly startsPaused: boolean;
  /** Engine extension (the Fray Mirage's Project): made ready the moment the object is built, in `construct` and `onSpecialPowerCreation`, rather than left charging. */
  private readonly readyAtStart: boolean;

  constructor(
    readonly def: SpecialPowerDef,
    readonly object: SimObject,
    readonly seq: number,
    private readonly hooks: PowerModuleHooks,
    opts: PowerRegisterOptions,
    private readonly k: Kernel,
  ) {
    this.startsAttack = opts.startsAttack === true;
    this.scriptOnly = opts.scriptOnly === true;
    this.startsPaused = opts.startsPaused === true;
    this.locked = opts.locked === true;
    this.readyAtStart = opts.readyAtStart === true;
  }

  /** The constructor body of `SpecialPowerModule` (run by `Kernel.register` once the slot is in the table). */
  construct(): void {
    // a pre-built (not under construction) object starts counting down; a shared-synced power waits for its first science or its first use
    if (!hasStatus(this.object.status, 'underConstruction') && !this.def.sharedSynced) {
      this.startRecharge();
      if (this.readyAtStart) this.availableTick = this.now;
    }
    if (this.startsPaused) this.pause(true);
    // a shared public-timer power of a structure whose science is already owned shows its countdown from the start
    if (this.pausedCount === 0 && this.def.sharedSynced && this.def.publicTimer && this.object.template.kinds.includes('structure')) this.joinPublicList();
  }

  private get now(): number {
    return this.k.world.tick;
  }

  isReady(): boolean {
    if (this.locked) return false;
    if (this.def.sharedSynced) return this.now >= this.k.getOrStart(this.object.owner, this.def);
    return this.pausedCount === 0 && this.now >= this.availableTick;
  }

  percentReady(): number {
    if (this.locked) return 0;
    if (this.pausedCount > 0 && this.pausedPercent === 1) return f32(0.99999); // do not consider it ready if paused
    if (this.isReady()) return 1;
    if (this.pausedCount > 0) return this.pausedPercent;
    const ready = this.def.sharedSynced ? this.k.getOrStart(this.object.owner, this.def) : this.availableTick;
    if (!(this.def.reloadTicks > 0)) return 1;
    return f32(1 - f32((ready - this.now) / this.def.reloadTicks));
  }

  readyTick(): number {
    if (this.def.sharedSynced) return this.k.getOrStart(this.object.owner, this.def);
    if (this.pausedCount > 0 || isDisabled(this.object)) return this.availableTick + (this.now - this.pausedOnTick);
    return this.availableTick;
  }

  pause(on: boolean): void {
    if (on) {
      if (this.pausedCount === 0) {
        // recorded with the first pause only: at the last unpause you would otherwise be credited the time between pauses as time served
        this.pausedOnTick = this.now;
        this.pausedPercent = this.percentReady();
      }
      this.pausedCount++;
    } else if (this.pausedCount > 0) {
      this.pausedCount--;
      if (this.pausedCount === 0) this.availableTick += this.now - this.pausedOnTick; // fully unpaused: the paused time is not time served
    }
  }

  startRecharge(): void {
    if (this.def.sharedSynced) this.k.resetOrStart(this.object.owner, this.def);
    else this.availableTick = this.now + this.def.reloadTicks;
  }

  setReadyTick(tick: number): void {
    this.availableTick = tick;
    this.pausedOnTick = this.now; // "If a script should change the ready frame, we need to update the paused frame" (SpecialPowerModule.cpp:173)
  }

  /** The uplink is owned: the power is activated as if its building had just finished, and is ready now when `readyNow` (the way a science makes a power ready: Player.cpp:2562). */
  unlock(readyNow: boolean): void {
    if (!this.locked) return;
    this.locked = false;
    this.onSpecialPowerCreation();
    if (readyNow) this.setReadyTick(this.now);
  }

  onSpecialPowerCreation(): void {
    if (this.locked) return;
    this.startRecharge();
    // "Dustin wants these special powers to start ready to fire, so here (and only here) we will expressly set them to ready-now"
    if (this.def.sharedSynced) {
      this.k.express(this.object.owner, this.def, this.now);
      this.availableTick = this.k.getOrStart(this.object.owner, this.def);
    }
    if (this.readyAtStart) this.availableTick = this.now;
    if (this.startsPaused) this.pause(true);
    if (this.def.publicTimer && this.object.template.kinds.includes('structure')) this.joinPublicList();
  }

  /** `addSuperweapon`: joins the public timer list once. */
  private joinPublicList(): void {
    if (this.activated) return;
    this.activated = true;
    const required = this.def.requiredScience;
    this.hiddenByScience = required !== null && this.k.world.players[this.object.owner]?.sciences.has(required) !== true;
  }

  initiate(target: PowerTarget, source: PowerSource): boolean {
    if (this.locked || this.pausedCount > 0 || isDisabled(this.object)) return false;
    const accepted = this.hooks.initiate(target, source);
    if (accepted === false) return false;
    // only a power the update module does not start triggers (and recharges) now; the other one is triggered by `markTriggered` from its update module
    if (!this.startsAttack) {
      const at = target.obj !== undefined ? this.k.world.get(target.obj)?.pos : target.pos;
      this.markTriggered(at === undefined ? undefined : { x: at.x, y: at.y }, target.obj);
    }
    return true;
  }

  markTriggered(pos?: Vec2, target?: ObjectId, to?: Vec2): void {
    const o = this.object;
    this.k.world.emit({
      type: 'specialPowerFired', player: o.owner, power: this.def.id, source: o.id,
      ...(target === undefined ? {} : { target }), ...(pos === undefined ? {} : { pos: { x: pos.x, y: pos.y } }), ...(to === undefined ? {} : { to: { x: to.x, y: to.y } }),
    }); // aboutToDoSpecialPower: BEFORE the recharge
    createViewObject(this.k.world, this.def, o.owner, pos);
    this.startRecharge();
  }

  view(): PowerTimerView {
    const percent = Math.max(0, Math.min(100, Math.trunc(this.percentReady() * 100)));
    // `unpowered` is not EA's: it has one pause count, and a brown-out is one of the things that raise it (the structure carries `DISABLED_UNDERPOWERED`)
    const unpowered = this.pausedCount > 0 && ((this.object.disabled[0] ?? 0) & UNDERPOWERED_MASK) !== 0;
    return { player: this.object.owner, power: this.def.id, source: this.object.id, readyTick: this.readyTick(), paused: this.pausedCount > 0 || this.locked, unpowered, percent };
  }
}

class Kernel implements PowerService {
  /** Registration order is the tie-break and the hash order after the object id. */
  private slots: Slot[] = [];
  private nextSeq = 0;
  /** Per player, per power id: the shared-synced ready tick (`Player::m_specialPowerReadyTimerList`). */
  private readonly table = new Map<PlayerIndex, Map<string, number>>();

  constructor(readonly world: World) {}

  // ---- the shared-synced table (Player.cpp:3293-3366)

  getOrStart(player: PlayerIndex, def: SpecialPowerDef): number {
    const t = this.table.get(player);
    const found = t?.get(def.id);
    if (found !== undefined) return found;
    this.put(player, def.id, this.world.tick); // the timer is added at `now`: ready now
    return this.world.tick;
  }

  resetOrStart(player: PlayerIndex, def: SpecialPowerDef): void {
    const found = this.table.get(player)?.get(def.id);
    this.put(player, def.id, found === undefined ? this.world.tick : this.world.tick + def.reloadTicks);
  }

  express(player: PlayerIndex, def: SpecialPowerDef, tick: number): void {
    this.put(player, def.id, tick);
  }

  private put(player: PlayerIndex, power: string, tick: number): void {
    let t = this.table.get(player);
    if (t === undefined) this.table.set(player, (t = new Map()));
    t.set(power, tick);
  }

  sharedReadyTick(player: PlayerIndex, powerId: string): number | null {
    return this.table.get(player)?.get(powerId) ?? null;
  }

  // ---- registration

  register(object: SimObject, powerId: string, hooks: PowerModuleHooks, opts: PowerRegisterOptions = {}): PowerSlot | null {
    const def = this.world.content.specialPowers.get(powerId);
    if (def === undefined) return null;
    const slot = new Slot(def, object, this.nextSeq++, hooks, opts, this);
    this.insert(slot);
    slot.construct();
    slot.wasReady = slot.isReady();
    return slot;
  }

  private insert(slot: Slot): void {
    // ids ascend as objects are created, so a new slot is almost always the last; a module added later to an older object is placed by (id, seq)
    let i = this.slots.length;
    while (i > 0 && (this.slots[i - 1] as Slot).object.id > slot.object.id) i--;
    this.slots.splice(i, 0, slot);
  }

  unregister(slot: PowerSlot): void {
    this.slots = this.slots.filter((s) => s !== slot);
  }

  onObjectRemoved(id: ObjectId): void {
    if (this.slots.some((s) => s.object.id === id)) this.slots = this.slots.filter((s) => s.object.id !== id);
  }

  slotsOf(object: SimObject): readonly PowerSlot[] {
    return this.slots.filter((s) => s.object === object);
  }

  // ---- queries

  private live(s: Slot): boolean {
    return !hasStatus(s.object.status, 'destroyed');
  }

  modulesOf(player: PlayerIndex, powerId: string): readonly PowerSlot[] {
    return this.slots.filter((s) => s.def.id === powerId && s.object.owner === player && this.live(s) && s.object.constructionPercent === CONSTRUCTION_COMPLETE);
  }

  mostReady(player: PlayerIndex, powerId: string): PowerSlot | null {
    const now = this.world.tick;
    let best: Slot | null = null;
    let lowest = 4294967295;
    for (const s of this.slots) {
      const o = s.object;
      if (s.def.id !== powerId || o.owner !== player) continue;
      if (hasStatus(o.status, 'underConstruction') || hasStatus(o.status, 'sold') || isDown(o) || s.scriptOnly || s.locked) continue;
      let ready = s.readyTick();
      if (isDisabled(o)) ready = LAST_RESORT; // a disabled source still counts, as a last resort, so its disabled button can appear on the shortcut
      if (ready < now) return s; // ready now and a match: the first one wins
      if (ready < lowest) {
        lowest = ready;
        best = s;
      }
    }
    return best;
  }

  viewOf(player: PlayerIndex): readonly PowerTimerView[] {
    return this.slots.filter((s) => s.object.owner === player && this.live(s) && s.object.constructionPercent === CONSTRUCTION_COMPLETE).map((s) => s.view());
  }

  /** EA keeps a disabled or paused superweapon's row in the list with its time frozen (`InGameUI::drawSuperweaponTimers` draws it whatever `isReady` says): so does this, flagged `paused`. */
  publicTimers(): readonly PowerTimerView[] {
    return this.slots
      .filter((s) => s.def.publicTimer && s.activated && !s.locked && !s.hiddenByScience && this.live(s) && s.object.template.kinds.includes('structure') && s.object.constructionPercent === CONSTRUCTION_COMPLETE)
      .sort((a, b) => a.object.owner - b.object.owner || a.object.id - b.object.id || a.seq - b.seq)
      .map((s) => s.view());
  }

  // ---- science and creation

  onScienceGranted(player: PlayerIndex, science: string): void {
    for (const s of [...this.slots]) {
      if (s.object.owner !== player || !this.live(s) || s.def.requiredScience !== science) continue;
      // "Turn on the power, and set it to be instantly ready, because that is cool." (Player.cpp:2562)
      s.onSpecialPowerCreation();
      s.setReadyTick(this.world.tick);
    }
  }

  onSpecialPowerCreation(object: SimObject): void {
    for (const s of this.slots) if (s.object === object) s.onSpecialPowerCreation();
  }

  // ---- timed disables (EA `Object::setDisabledUntil`, Milestone 6b additive)

  /** (object id, type) -> the tick the type is cleared. Ascending object id, then type name, in the hash. */
  private readonly disabledUntil = new Map<string, { obj: SimObject; type: DisabledType; until: number }>();

  setDisabledUntil(obj: SimObject, type: DisabledType, until: number): void {
    const key = `${obj.id}:${type}`;
    const held = this.disabledUntil.get(key);
    if (held !== undefined && held.until >= until) return; // EA never shortens a disable
    this.world.setDisabled(obj, type, true);
    this.disabledUntil.set(key, { obj, type, until });
  }

  /** Clears every disable due next tick: an object disabled until tick T is enabled when the updates of tick T run. */
  private expireDisables(): void {
    if (this.disabledUntil.size === 0) return;
    const next = this.world.tick + 1;
    const due = [...this.disabledUntil.entries()].filter(([, v]) => v.until <= next).sort((a, b) => a[1].obj.id - b[1].obj.id || (a[1].type < b[1].type ? -1 : 1));
    for (const [key, v] of due) {
      this.disabledUntil.delete(key);
      if (!isDown(v.obj)) this.world.setDisabled(v.obj, v.type, false);
    }
  }

  /** Scheduler step: a module whose readiness flipped to ready emits `specialPowerReady` once. */
  step(): void {
    this.expireDisables();
    for (const s of this.slots) {
      const ready = s.isReady();
      if (ready && !s.wasReady && this.live(s)) this.world.emit({ type: 'specialPowerReady', player: s.object.owner, power: s.def.id, source: s.object.id });
      s.wasReady = ready;
    }
  }

  writeHash(h: HashWriter): void {
    if (this.slots.length === 0 && this.table.size === 0 && this.disabledUntil.size === 0) return; // a world with no power hashes as it always did
    h.u32(this.slots.length);
    for (const s of this.slots) {
      h.u32(s.object.id);
      h.str(s.def.id);
      h.f64(s.availableTick);
      h.u32(s.pausedCount);
      h.f64(s.pausedOnTick);
      h.f64(s.pausedPercent);
      if (s.locked) h.bool(true); // nothing is written for a slot that is not locked, so a world without the 2050 hack hashes as it always did
    }
    const players = [...this.table.keys()].sort((a, b) => a - b);
    h.u32(players.length);
    for (const p of players) {
      const t = this.table.get(p) as Map<string, number>;
      const powers = [...t.keys()].sort();
      h.u32(p);
      h.u32(powers.length);
      for (const id of powers) {
        h.str(id);
        h.f64(t.get(id) as number);
      }
    }
    // Milestone 6b: written only while a timed disable is pending, so a world that never used one hashes as it always did
    if (this.disabledUntil.size > 0) {
      const all = [...this.disabledUntil.values()].sort((a, b) => a.obj.id - b.obj.id || (a.type < b.type ? -1 : 1));
      h.u32(all.length);
      for (const v of all) {
        h.u32(v.obj.id);
        h.str(v.type);
        h.f64(v.until);
      }
    }
  }
}

export function createPowerService(world: World): PowerService {
  return new Kernel(world);
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Slot, Kernel);
