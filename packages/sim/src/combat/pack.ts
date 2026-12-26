// Owner: 2050 (FI-6b-8, docs/components/pack-unpack.md). `unpack` and `pack`: an object turns into another one, in place, after a delay. The Kiln Hive unpacks into a Drill Yard where it stands, and that
// Drill Yard packs back into a Hive; 6c's Caravans (Hideout, Cache, Ark) reuse the same two components with other templates. Both are a no-target special power (`power.ability` with `specialPower`).
//
//   - `unpack` (a vehicle that becomes a structure): after `seconds` the object is replaced by `into` (null: the template it was made from, `carried`). The footprint must be legal where it stands
//     (`isLegalToBuild` with the terrain and overlap checks only: the build radius is not asked). The verdict refuses `illegalLocation` otherwise, at the press and again when the time is up.
//   - `pack` (a structure that becomes a vehicle): the same, without the footprint. With `always` false it works only on an object an unpack made (the saved `packable` flag), so a Drill Yard built
//     in the base does not pack.
//   - `fastUpgrade` (FI-6c-13a, Quick Hitch): while the owner holds that player upgrade the change takes half `seconds`. Read at the press.
//   - what the replacement does (`replaceObject`, upgrades/replaceObject.ts: destroy, create, `buildComplete` without the one-shot `spawn`): the new object takes the owner, the place, the heading, the name and the HEALTH RATIO
//     of the old one, and `objectReplaced {from, to}` is emitted. Passengers are put out first and step back in when the new object can carry them (otherwise they stay outside); production is cancelled
//     and refunded at the press and again at the end; Taps on the object are let out alive at its edge; an Override record follows the new id; the Mesh is swept. Own units left standing in a new
//     footprint are walked out along the line from its centre (no random draw). The AI's team membership is deliberately ended (aiplayer/player.ts): a structure is not a team member.
//   - the HQ rules (FI-6c-13b, the Hideout): a structure that packs hands what an id change would lose to the object it becomes, and the object that unpacks hands it back to the new structure.
//     `heldTimers`: every special power the structure hosts keeps its REMAINING time exactly (frozen while packed, whatever the power: the hack power, the `power.spawn` powers), and a hack power that was
//     unlocked stays unlocked (a new slot would start locked and, on its unlock, ready now). `heldUpgrades`: the object upgrades it held (the base shield, Base Stealth) are given again on unpack.
//     While packed the Caravan has none of the structure's modules: radar is off (the radar count is released with the structure and counted again by the new one), the hackers it held stand outside
//     (the Caravan carries nobody), a Tap is let out alive, and its production is cancelled and refunded. A power timer that is shared by the player (`sharedSynced`) is the player's, not the structure's: it is not held.
//   - state (saved, hashed only while it holds something): `carried` (the template the new object was made from, so it can go back), `packable`, `until` (the tick the change happens, 0 when idle), and the
//     held `heldTimers` and `heldUpgrades` (empty unless a structure with powers or object upgrades packed).
//     A move order, a disable or the object's death cancels the change. The clock is the object's own update every tick; a checkpoint inside it restores to the same hashes.
//
// No random draw and no `**`: everything is + - * / and comparisons, one sqrt for a bounding circle.

import type { PackConfig } from '@threat-command/packs/sim';
import type { CommandRejectReason, Component, ComponentFactory, ContainSlot, Ctx, DeathInfo, HashWriter, ObjectId, PowerTarget, SimObject, Sleep, TemplateDef, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { isLegalToBuild, potentialCollisions } from '../construction/placement';
import { isStructure } from '../construction/queries';
import { hasStatus } from '../core/status';
import { persistClasses } from '../persist/registry';
import { addSpecialPowerUpdate } from '../power/updateSlot';
import type { SpecialPowerUpdate } from '../power/updateSlot';
import { releaseTapsOn } from '../tap';
import { replaceObject } from '../upgrades/replaceObject';
import { sweepAllAuras } from './aura';
import { overridesOf } from './override';
import { moduleKey } from './slots';

/** One special power a packed structure hosts: the ticks it still needs (0: ready) and whether its slot was still locked (the hack uplink). */
export interface HeldTimer { power: string; remaining: number; locked: boolean }

const dead = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying');

/** Goals that walk the object somewhere: a move order cancels the change. */
const MOVING_GOALS: ReadonlySet<string> = new Set(['move', 'attackMove', 'guardPosition', 'guardObject']);

/** The bounding circle of a shape, so a walk-out point clears the whole footprint. */
function reachOf(g: { shape: string; majorRadius: number; minorRadius: number }): number {
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

/** Walks own and neutral units that stand in `made`'s footprint out along the line from its centre; `keep` are the ones that went inside. */
function walkOut(world: World, made: SimObject, keep: ReadonlySet<ObjectId>): void {
  const radius = reachOf(made.geometry);
  for (const them of potentialCollisions(world, made.geometry, made.pos.x, made.pos.y, made.yaw)) {
    if (them.id === made.id || keep.has(them.id) || isStructure(them) || them.slots.ai === undefined || them.containedBy !== null) continue;
    if (world.relationship(made.owner, them.owner) === 'enemies') continue; // an enemy is never moved: the unpack is refused while one stands there (`enemyInWay`)
    const dx = them.pos.x - made.pos.x;
    const dy = them.pos.y - made.pos.y;
    const d = Math.sqrt(dx * dx + dy * dy);
    const ux = d > 0 ? dx / d : 1;
    const uy = d > 0 ? dy / d : 0;
    const out = radius + reachOf(them.geometry) + 20;
    them.slots.ai.moveTo({ x: made.pos.x + ux * out, y: made.pos.y + uy * out });
  }
}

/**
 * The template a packed object will unpack into, for the player's `maxSimultaneousOfType` count: a Caravan made from a Hideout is a Hideout to the limit, a Caravan made from a Cache
 * is a Cache. Null for anything that is not an unpack with no fixed `into` that holds a carried template (a structure mid-pack is still its own template and counts as itself).
 */
export function packedAs(world: World, obj: SimObject): TemplateDef | null {
  for (const c of obj.components) {
    if (c instanceof PackBody && c.type === 'unpack' && c.cfg.into === null && c.carried !== '') return world.content.template(c.carried) ?? null;
  }
  return null;
}

export class PackBody implements Component, SpecialPowerUpdate {
  readonly type: string;
  /** The template the object was made from by a pack or an unpack (what it goes back to); '' when it was not. */
  carried = '';
  /** An unpack or a pack made this object: it may pack back even when `always` is false. */
  packable = false;
  /** The tick the change happens, 0 when none is under way. */
  until = 0;
  /** FI-6c-13b: the powers of the structure this object was packed from, with the time each still needs (see the header); empty otherwise. */
  heldTimers: HeldTimer[] = [];
  /** FI-6c-13b: the object upgrades of the structure this object was packed from, in the order it held them. */
  heldUpgrades: string[] = [];

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: PackConfig, private readonly world: World, type: 'pack' | 'unpack') {
    this.type = type;
  }

  serves(power: string): boolean {
    return this.cfg.specialPower !== null && power === this.cfg.specialPower;
  }

  /** The template the object becomes: the configured one, else the one it was made from; null when neither. */
  into(): TemplateDef | null {
    const id = this.cfg.into ?? (this.carried === '' ? null : this.carried);
    return id === null ? null : this.world.content.template(id) ?? null;
  }

  /** Whether the change is under way. */
  busy(): boolean {
    return this.until !== 0;
  }

  /**
   * Whether a `to` footprint is legal where the object stands: the terrain and the overlap, not the build radius. A barracks does not ask for its own exit lane: it unpacks facing
   * wherever it was driving, with no ghost to show the lane, and a Camp's own free Snare Post stands in it. Other buildings' lanes are still kept clear.
   */
  private legalHere(to: TemplateDef): boolean {
    const { world, obj } = this;
    return isLegalToBuild(world, obj, to.id, { x: obj.pos.x, y: obj.pos.y }, obj.yaw,
      to.kinds.includes('fsBarracks') ? ['terrain', 'noOverlap', 'ownDoorMayBeBlocked'] : ['terrain', 'noOverlap']) === 'ok';
  }

  /** An enemy unit standing where the new footprint would be: it is not ours to push, so the change is refused (illegalLocation) at the press and again when the time is up. */
  private enemyInWay(to: TemplateDef): boolean {
    const { world, obj } = this;
    if (!to.kinds.includes('structure')) return false;
    for (const them of potentialCollisions(world, to.geometry, obj.pos.x, obj.pos.y, obj.yaw)) {
      if (them.id === obj.id || isStructure(them) || them.containedBy !== null || dead(them)) continue;
      if (world.relationship(obj.owner, them.owner) === 'enemies') return true;
    }
    return false;
  }

  /** The verdict the sim, the control bar and the AI share: null when the press may start the change now. */
  targetVerdict(_power: string, _target: PowerTarget): CommandRejectReason | null {
    const { obj } = this;
    if (obj.containedBy !== null || dead(obj) || hasStatus(obj.status, 'underConstruction') || this.until !== 0) return 'invalidTarget';
    if ((obj.disabled[0] ?? 0) !== 0) return 'invalidTarget';
    if (this.type === 'pack' && !this.cfg.always && !this.packable) return 'invalidTarget';
    const to = this.into();
    if (to === null) return 'invalidTarget';
    if (to.kinds.includes('structure') && (!this.legalHere(to) || this.enemyInWay(to))) return 'illegalLocation';
    return null;
  }

  /** The time the change takes now: `seconds`, halved while the owner holds the `fastUpgrade` player upgrade (Quick Hitch, FI-6c-13a). */
  private changeSeconds(): number {
    const fast = this.cfg.fastUpgrade;
    const held = fast !== undefined && fast !== null && this.world.players[this.obj.owner]?.upgrades.has(fast) === true;
    return held ? this.cfg.seconds / 2 : this.cfg.seconds;
  }

  /** The press. The power has no reload: the change under way (`until`) is what refuses a second press. */
  initiate(power: string, target: PowerTarget): boolean {
    const { world, obj } = this;
    if (this.targetVerdict(power, target) !== null) return false;
    obj.slots.ai?.stop();
    obj.slots.locomotion?.clearGoal();
    obj.slots.production?.cancelAll(true);
    this.until = world.tick + Math.max(1, Math.round(this.changeSeconds() * TICKS_PER_SECOND));
    world.wake(obj, this);
    return true;
  }

  private moving(): boolean {
    const ai = this.obj.slots.ai;
    if (ai !== undefined && MOVING_GOALS.has(ai.goal().kind)) return true;
    const loco = this.obj.slots.locomotion?.state();
    return loco === 'moving' || loco === 'waitingForPath';
  }

  update(ctx: UpdateContext): Sleep {
    if (this.until === 0) return SLEEP_FOREVER;
    if (dead(this.obj) || (this.obj.disabled[0] ?? 0) !== 0 || this.moving()) {
      this.until = 0;
      return SLEEP_FOREVER;
    }
    if (ctx.tick < this.until) return 1;
    this.until = 0;
    this.complete();
    return SLEEP_FOREVER;
  }

  /** The change itself: see the header for the order. */
  private complete(): void {
    const { world, obj } = this;
    const to = this.into();
    if (to === null || (to.kinds.includes('structure') && (!this.legalHere(to) || this.enemyInWay(to)))) return; // the spot was taken while it ran: nothing changes
    const from = obj.id;
    const wasTemplate = obj.template.id;
    const contain = obj.slots.contain as ContainSlot | undefined;
    const riders: SimObject[] = [];
    if (contain !== undefined) {
      for (const id of [...contain.passengers()]) {
        const r = world.get(id);
        if (r === undefined || dead(r)) continue;
        contain.remove(r);
        riders.push(r);
      }
    }
    obj.slots.production?.cancelAll(true);
    releaseTapsOn(world, obj);
    const carry = this.cfg.carry === true; // the Hideout and its Caravan: see the header
    const timers = carry ? this.holdTimers() : [];
    const upgrades = carry ? [...obj.upgrades] : [];
    const packing = carry && isStructure(obj);
    const made = replaceObject(world, obj, to.id, { healthRatio: true, name: true, announce: true, replacement: true });
    if (made === undefined) return;
    overridesOf(world)?.follow(from, made.id);
    const inside = new Set<ObjectId>();
    const into = made.slots.contain as ContainSlot | undefined;
    if (into !== undefined) {
      for (const r of riders) {
        if (dead(r) || !into.canContain(r) || !into.add(r)) continue;
        inside.add(r.id);
      }
    }
    const back = made.components.find((c): c is PackBody => c instanceof PackBody);
    if (back !== undefined) {
      back.carried = wasTemplate;
      back.packable = true;
      if (packing) {
        back.heldTimers = timers; // packing: the Caravan holds what the structure had
        back.heldUpgrades = upgrades;
      }
    }
    if (carry) this.restore(made); // unpacking: the Caravan gives back what it held
    if (isStructure(made)) walkOut(world, made, inside);
    sweepAllAuras(world);
  }

  /** The remaining time of every non-shared power slot of the object: what it holds while it is packed. */
  private holdTimers(): HeldTimer[] {
    const { world, obj } = this;
    const held: HeldTimer[] = [];
    for (const s of world.powers.slotsOf(obj)) {
      if (s.def.sharedSynced) continue; // the player's table, not the structure's
      held.push({ power: s.def.id, remaining: Math.max(0, Math.ceil(s.readyTick() - world.tick)), locked: s.locked });
    }
    return held;
  }

  /** Unpacking: gives the object upgrades back, then sets every power of the new structure to the time it held, after which the stash is empty. */
  private restore(made: SimObject): void {
    const { world } = this;
    for (const u of this.heldUpgrades) world.giveObjectUpgrade(made, u);
    for (const t of this.heldTimers) {
      const slot = world.powers.slotsOf(made).find((s) => s.def.id === t.power);
      if (slot === undefined) continue;
      if (!t.locked && slot.locked) slot.unlock(false); // it was unlocked: the new slot is not made ready now by its own unlock
      if (!slot.locked) slot.setReadyTick(world.tick + t.remaining);
    }
    this.heldTimers = [];
    this.heldUpgrades = [];
  }

  onDie(_ctx: Ctx, _info: DeathInfo): void {
    this.until = 0;
  }

  writeHash(h: HashWriter): void {
    if (this.until === 0 && !this.packable) return;
    h.u32(this.until);
    h.bool(this.packable);
    h.str(this.carried);
    const timers = this.heldTimers ?? []; // a checkpoint mutation run (--checkpoint-omit) leaves the field out of the restored object
    const upgrades = this.heldUpgrades ?? [];
    if (timers.length === 0 && upgrades.length === 0) return; // written only while a packed structure holds something
    h.u32(timers.length);
    for (const t of timers) {
      h.str(t.power);
      h.u32(t.remaining);
      h.bool(t.locked);
    }
    h.u32(upgrades.length);
    for (const u of upgrades) h.str(u);
  }
}

function factoryOf(type: 'pack' | 'unpack'): ComponentFactory {
  return {
    type,
    phase: 'normal',
    status: 'ported',
    create(obj, config, ctx): Component {
      const body = new PackBody(moduleKey(obj, ctx, type), obj, config as PackConfig, ctx.world, type);
      addSpecialPowerUpdate(obj, body);
      return body;
    },
  };
}

export const packFactories: readonly ComponentFactory[] = [factoryOf('unpack'), factoryOf('pack')];

/** The pack or unpack component of an object, or undefined. */
export function packOf(o: SimObject): PackBody | undefined {
  return o.components.find((c): c is PackBody => c instanceof PackBody);
}

// Save/load stage 2: the class a checkpoint may hold (persist/registry.ts). `carried`, `packable` and `until` are its own state and are saved.
persistClasses(PackBody);
