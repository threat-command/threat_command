// Owner: 2050 (faction identity, docs/plans/2050-faction-identity.md section 5 and tasks FI-5b and FI-5c). `tap`: the hackers' field role. Spec: docs/components/tap.md.
//
// A hacker ordered into an enemy structure (the enter-collide kind `tap`, command `enterAndCollide`) goes inside and lives there: hidden as the Hijacker is (statuses `noCollisions`, `masked`,
// `unselectable`, out of the partition), unable to leave, until the structure dies (the hacker dies with it) or the owner flushes it. While it lives the Tap does its faction's work: Kiln
// siphons money from the owner every second, Fray disables the structure for `disableSeconds` and lets it work for `cooldownSeconds`, repeating (the shell of Argent and the power of the Null
// Directive are FI-5c: while a shell Tap lives, the tapper's lowest-id live Command Hub fires its Tap Cannon at a point drawn uniformly inside a disc of `radius` around the structure every
// `periodTicks`; while a power Tap lives, `percent` of the structure's power output is moved from its owner's supply to the tapper's, reconciled every `FLUSH_SCAN_TICKS`). A player may hold `limit` Taps and one per structure.
//
// The flush: a hacker, in the open or inside the owner's headquarters bay, checks every `FLUSH_SCAN_TICKS` for enemy Taps in the owner's structures within
// `flushRange` of the structure's edge (inside a bay: the structure it sits in) and kills each. Nothing else ends a Tap. A detector of the structure's owner within its detection range of the
// structure marks the Tap (sticky, until it ends) and the owner is told with `tapDetected`.
//
// Determinism: every scan walks the objects in ascending id; the arithmetic is + - * and comparisons of squared distances, plus one Math.sqrt for a bounding circle. A tapped hacker updates every
// tick, and a free one only on ticks that are a multiple of FLUSH_SCAN_TICKS, so the result does not depend on when a checkpoint rebuilt the schedule. Only 2050 content configures `tap`
// (parts/u2050.ts), so no Zero Hour object is touched.

import type { TapConfig } from '@threat-command/packs/sim';

/** The config as the component receives it: `convertUnits` turns the pack's `slowPercent: 25` into `slowFraction: 0.25` (content/units.ts). */
export type TapRunConfig = Omit<TapConfig, 'slowPercent'> & { slowFraction?: number };
import type { Component, ComponentFactory, Ctx, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, World } from '../contracts';
import { SLEEP_FOREVER, TICKS_PER_SECOND } from '../contracts';
import { disableUntil } from '../combat/timedDisable';
import { DAMAGE_UNRESISTABLE, DEATH_NORMAL, makeDamageInfo } from '../combat/damage';
import { groundHeight } from '../combat/geom';
import { moduleKey, weaponsOf } from '../combat/slots';
import { inFaradayField } from '../combat/aura';
import { hasStatus, setStatus } from '../core/status';
import { attachInfiltrate } from '../infiltrate/slot';
import { persistClasses } from '../persist/registry';
import { playerFactorNamed } from '../player/factors';
import { Exchange } from '../supply/exchange';
import { IDLE_AI } from '../specialAbility/busy';
import { detectorOf } from '../vision/detector';
import { markTapSlow } from './slow';

/** Ticks between a free hacker's flush scans, and between a tap's detector scans when the config names none. */
export const FLUSH_SCAN_TICKS = 15;
/** Kinds of structure a Tap never enters: walls, mines, bridges and helpers have no worker inside. */
export const NOT_TAPPABLE = ['wall', 'fence', 'mine', 'boobyTrap', 'bridge', 'inert', 'unattackable'] as const;
const HIDDEN = ['noCollisions', 'masked', 'unselectable'] as const;

const gone = (o: SimObject): boolean => hasStatus(o.status, 'destroyed') || hasStatus(o.status, 'dying') || hasStatus(o.status, 'sold');

/** The tap component of an object, or undefined. */
export function tapOf(o: SimObject): TapBody | undefined {
  return o.components.find((c): c is TapBody => c.type === 'tap');
}

/** The bounding circle of an object, so a range is measured from its edge. */
function reach(o: SimObject): number {
  const g = o.geometry;
  return g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius;
}

function sq2(a: { x: number; y: number }, b: { x: number; y: number }): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return dx * dx + dy * dy;
}

/** Every Tap of the world that is inside a structure, ascending by the hacker's id. */
export function liveTaps(world: World): TapBody[] {
  const out: TapBody[] = [];
  for (const o of world.objects()) {
    const t = tapOf(o);
    if (t !== undefined && t.building !== 0 && !gone(o)) out.push(t);
  }
  return out;
}

/**
 * Lets every Tap on `building` out alive at its edge (the building is about to be replaced: a Hive that unpacked, a structure that packs, docs/components/pack-unpack.md). Each Tap ends with
 * `tapEnded` reason `released`, as when a structure passes to the tapper's side. Returns how many were let out.
 */
export function releaseTapsOn(world: World, building: SimObject): number {
  let n = 0;
  for (const t of liveTaps(world)) {
    if (t.building !== building.id) continue;
    t.releaseAt(world, building);
    world.wake(t.hacker(), t); // a free hacker looks for Taps to flush again
    n++;
  }
  return n;
}

/** How many Taps `player` holds. */
export function tapCount(world: World, player: number): number {
  let n = 0;
  for (const t of liveTaps(world)) if (t.owner() === player) n++;
  return n;
}

export class TapBody implements Component {
  readonly type = 'tap';
  /** The structure the hacker is inside, or 0 when it is free. */
  building: ObjectId = 0;
  /** The tick the Tap was placed. */
  since = 0;
  /** The tick the effect next acts (the siphon's next second, the Fray disable's next phase); 0 when free. */
  nextEffectTick = 0;
  /** The tick the owner's detectors are next looked at for a mark. */
  nextMarkTick = 0;
  /** Null Directive power Tap: the power the Tap holds, taken from the structure's owner (as demand) and given to the tapper (as supply). */
  held = 0;
  /** The player the held power was taken from (the structure's owner when it was taken). */
  heldFrom = 0;
  /** The part of `held` that was charged to the owner as demand: less than `held` (0) when the owner has no grid to charge it to. */
  charged = 0;
  /** A detector of the structure's owner has found the Tap (sticky until it ends). */
  marked = false;
  private world: World | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, readonly cfg: TapRunConfig) {}

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
    attachInfiltrate(this.obj, {
      kind: 'tap',
      validate: (target) => this.refusal(target),
      execute: (target) => this.enter(target),
    });
  }

  owner(): number {
    return this.obj.owner;
  }

  /** The refusal for entering `target`, or null (the same verdict for the order, the cursor and the contact). */
  refusal(target: SimObject): ReturnType<NonNullable<SimObject['slots']['infiltrate']>['validate']> {
    const world = this.world as World;
    if (this.building !== 0) return 'invalidTarget';
    if (!target.template.kinds.includes('structure') || NOT_TAPPABLE.some((k) => target.template.kinds.includes(k))) return 'invalidTarget';
    if (world.relationship(this.obj.owner, target.owner) !== 'enemies') return 'invalidTarget';
    // a structure inside its owner's Faraday field takes no new Tap (solar.io, 2026-11-14, FI-6b-6); one already tapped keeps its Tap
    if (inFaradayField(world, target)) return 'invalidTarget';
    // a structure that produces no power gives a power Tap nothing to take, unless the Tap has a draw of its own for such a structure (`idleDraw`: the Mite)
    if (this.cfg.effect === 'power' && target.template.energy.production <= 0 && (this.cfg.idleDraw ?? 0) <= 0) return 'invalidTarget';
    let mine = 0;
    for (const t of liveTaps(world)) {
      if (t.owner() !== this.obj.owner) continue;
      if (t.building === target.id) return 'invalidTarget'; // one Tap per structure per player
      mine++;
    }
    return mine >= this.cfg.limit ? 'maxSimultaneous' : null;
  }

  /** The contact: the hacker goes in (EA Hijacker's `ride`, without the ejection). */
  private enter(target: SimObject): boolean {
    const world = this.world as World;
    const me = this.obj;
    this.building = target.id;
    this.since = world.tick;
    this.marked = false;
    this.nextMarkTick = world.tick + this.markScan();
    for (const s of HIDDEN) setStatus(me.status, s);
    me.slots.ai?.run(IDLE_AI, 'ai'); // "By setting him to idle, we will prevent him from entering the target after this gets called."
    world.services.partition.remove(me);
    me.pos.x = target.pos.x;
    me.pos.y = target.pos.y;
    me.pos.z = target.pos.z;
    world.emit({ type: 'tapPlaced', building: target.id, by: me.owner, hacker: me.id });
    if (this.cfg.effect === 'disable') {
      disableUntil(world, target, 'hacked', world.tick + this.cfg.disableSeconds * TICKS_PER_SECOND);
      this.nextEffectTick = world.tick + (this.cfg.disableSeconds + this.cfg.cooldownSeconds) * TICKS_PER_SECOND;
    } else if (this.cfg.effect === 'shell') {
      this.nextEffectTick = world.tick + this.cfg.periodTicks;
    } else if (this.cfg.effect === 'power') {
      this.nextEffectTick = world.tick;
    } else {
      this.nextEffectTick = world.tick + TICKS_PER_SECOND;
    }
    world.wake(me, this);
    return true;
  }

  private markScan(): number {
    return this.cfg.markScanTicks > 0 ? this.cfg.markScanTicks : FLUSH_SCAN_TICKS;
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    if (gone(me)) return SLEEP_FOREVER;
    if (this.building === 0) return this.flushScan(world);
    const target = world.get(this.building);
    if (target === undefined || gone(target)) {
      this.end(world, 'buildingLost');
      this.killSelf(world);
      return SLEEP_FOREVER;
    }
    if (world.relationship(me.owner, target.owner) !== 'enemies') {
      // the structure passed to the tapper's side: the hacker comes out alive at its edge
      this.releaseAt(world, target);
      return SLEEP_FOREVER;
    }
    if (this.cfg.effect === 'power' && this.slows(target)) markTapSlow(target, world.tick, this.slowPercent());
    if (world.tick >= this.nextEffectTick) this.effect(world, target);
    if (!this.marked && world.tick >= this.nextMarkTick) this.markScanStep(world, target);
    return 1;
  }

  hacker(): SimObject { return this.obj; }

  /** The hacker comes out alive at the edge of `target` and the Tap ends (`tapEnded`, reason `released`). */
  releaseAt(world: World, target: SimObject): void {
    const me = this.obj;
    this.end(world, 'released');
    for (const s of HIDDEN) setStatus(me.status, s, false);
    me.pos.x = target.pos.x + reach(target) + 10;
    me.pos.y = target.pos.y;
    world.services.partition.update(me);
  }

  /** The effect the faction's Tap does, once its tick has come. */
  private effect(world: World, target: SimObject): void {
    switch (this.cfg.effect) {
      case 'siphon': {
        const victim = world.players[target.owner];
        if (victim !== undefined) {
          const take = Math.min(this.cfg.ratePerSecond, victim.money);
          if (take > 0 && world.services.economy.withdraw(target.owner, take, 'tap')) world.services.economy.deposit(this.obj.owner, take, 'tap');
        }
        this.nextEffectTick += TICKS_PER_SECOND;
        return;
      }
      case 'disable': {
        const cycle = (this.cfg.disableSeconds + this.cfg.cooldownSeconds) * TICKS_PER_SECOND;
        disableUntil(world, target, 'hacked', this.nextEffectTick + this.cfg.disableSeconds * TICKS_PER_SECOND);
        this.nextEffectTick += cycle;
        return;
      }
      case 'shell': {
        this.shell(world, target);
        this.nextEffectTick += Math.max(1, this.cfg.periodTicks);
        return;
      }
      case 'power': {
        this.reconcilePower(world, target, this.wantedPower(target), this.wantedCharge(world, target));
        this.nextEffectTick += FLUSH_SCAN_TICKS;
        return;
      }
    }
  }

  /**
   * One shell: the tapper's lowest-id live, finished Command Hub fires its Tap Cannon at a point drawn uniformly inside the disc of `radius` around the structure (two draws, redrawn while
   * outside the disc). No Hub: nothing is drawn and nothing is fired, so the period passes.
   */
  private shell(world: World, target: SimObject): void {
    let hub: SimObject | undefined;
    for (const o of world.objects()) {
      if (o.owner !== this.obj.owner || gone(o) || hasStatus(o.status, 'underConstruction') || !o.template.kinds.includes('commandCenter')) continue;
      hub = o;
      break; // ascending id: the oldest
    }
    const weapons = hub === undefined ? undefined : weaponsOf(hub);
    if (hub === undefined || weapons === undefined) return;
    const r = this.cfg.radius;
    let x = 0;
    let y = 0;
    do {
      x = world.rng.real(-r, r);
      y = world.rng.real(-r, r);
    } while (x * x + y * y > r * r);
    const px = target.pos.x + x;
    const py = target.pos.y + y;
    weapons.forceFire('primary', { x: px, y: py, z: groundHeight(world, px, py, target.pos.z) });
  }

  /**
   * What the structure puts out to its owner's grid now: its template's production plus the bonus of a power-plant upgrade it holds (Plasma Injectors), while it is finished and not
   * disabled (a disabled producer is out of its owner's supply), and nothing while a Grid Lease has the power (the lease took it off the owner's grid already; taking half again would
   * charge the owner twice and give the tapper power nobody makes).
   */
  private currentOutput(target: SimObject): number {
    if (hasStatus(target.status, 'underConstruction') || (target.disabled[0] ?? 0) !== 0) return 0;
    let output = Math.max(0, target.template.energy.production);
    if (target.components.some((c) => c.type === 'upgrade.powerPlant' && c.upgrade?.executed === true)) output += Math.max(0, target.template.energy.bonus);
    if (target.components.some((c) => c instanceof Exchange && c.cfg.source === 'lease' && c.selling())) return 0;
    return output;
  }

  /** A power Tap in a structure that makes no power draws `idleDraw` from it and slows it by `slowPercent` (the structure works, so it stops while it is unfinished or disabled). */
  private slowPercent(): number {
    return Math.round((this.cfg.slowFraction ?? 0) * 100);
  }

  private slows(target: SimObject): boolean {
    return target.template.energy.production <= 0 && this.slowPercent() > 0 && !hasStatus(target.status, 'underConstruction') && (target.disabled[0] ?? 0) === 0;
  }

  private wantedPower(target: SimObject): number {
    // `tap.take` (a general's factor; undefined while no owned upgrade names it, so nothing below runs and the numbers are as before): the idle draw is scaled by it, the plant share is
    // `percent × take` capped at all of the output
    const take = this.tapTake();
    if (target.template.energy.production <= 0) {
      if (!this.slows(target)) return 0;
      return Math.floor(take === undefined ? (this.cfg.idleDraw ?? 0) : (this.cfg.idleDraw ?? 0) * take);
    }
    if (take === undefined) return Math.floor((this.currentOutput(target) * this.cfg.percent) / 100);
    return Math.floor((this.currentOutput(target) * Math.min(100, this.cfg.percent * take)) / 100);
  }

  private tapTake(): number | undefined {
    return this.world === undefined ? undefined : playerFactorNamed(this.world, this.obj.owner, 'tap.take');
  }

  /** What of the wanted power is charged to the structure's owner: all of it, except the idle draw of an owner whose grid makes no power (the Fray have none; nothing is taken from nobody). */
  private wantedCharge(world: World, target: SimObject): number {
    const want = this.wantedPower(target);
    if (target.template.energy.production > 0) return want;
    return (world.players[target.owner]?.energyProduction ?? 0) > 0 ? want : 0;
  }

  /** Moves the held power to `want`: the tapper's supply changes by the difference and the owner's demand by that of `charge` (the same amount, but for an idle draw on an owner with no grid). */
  private reconcilePower(world: World, target: SimObject | undefined, want: number, charge = want): void {
    const delta = want - this.held;
    const chargeDelta = charge - this.charged;
    if (delta === 0 && chargeDelta === 0) return;
    const economy = world.services.economy;
    if (this.held === 0 && this.charged === 0 && target !== undefined) this.heldFrom = target.owner;
    // `upkeep(player, draw, on)`: a positive draw is demand, a negative one supply, `on` false takes it back; so a take of m is demand m on the owner and supply m for the tapper, a give-back the reverse
    if (chargeDelta !== 0) economy.upkeep(this.heldFrom, Math.abs(chargeDelta), chargeDelta > 0);
    if (delta !== 0) economy.upkeep(this.obj.owner, -Math.abs(delta), delta > 0);
    this.held = want;
    this.charged = charge;
  }

  /** The owner's detectors: a live, enabled one within its detection range of the structure's centre marks the Tap. */
  private markScanStep(world: World, target: SimObject): void {
    this.nextMarkTick = world.tick + this.markScan();
    for (const o of world.objects()) {
      if (o.owner !== target.owner || gone(o) || hasStatus(o.status, 'underConstruction')) continue;
      const d = detectorOf(o) as (Component & { enabled: boolean; detectionRange(): number }) | undefined;
      if (d === undefined || !d.enabled) continue;
      const range = d.detectionRange();
      if (sq2(o.pos, target.pos) > range * range) continue;
      this.marked = true;
      world.emit({ type: 'tapDetected', building: target.id, owner: target.owner, by: this.obj.owner });
      return;
    }
  }

  /** A free hacker (no upgrade needed): every `FLUSH_SCAN_TICKS` it finds the enemy Taps it is near and kills them. */
  private flushScan(world: World): Sleep {
    const me = this.obj;
    const phase = world.tick % FLUSH_SCAN_TICKS;
    if (phase !== 0) return FLUSH_SCAN_TICKS - phase;
    const range = this.cfg.flushRange;
    for (const t of liveTaps(world)) {
      if (world.relationship(me.owner, t.owner()) !== 'enemies') continue;
      const b = world.get(t.building);
      if (b === undefined || gone(b) || b.owner !== me.owner) continue;
      if (me.containedBy !== null) {
        if (me.containedBy !== b.id) continue; // in a bay: the structure it sits in
      } else {
        const r = reach(b) + range;
        if (sq2(me.pos, b.pos) > r * r) continue;
      }
      t.end(world, 'flushed');
      t.killSelf(world);
    }
    return FLUSH_SCAN_TICKS;
  }

  /** Ends the Tap's hold on its structure (the hacker is killed or released by the caller). */
  end(world: World, reason: 'buildingLost' | 'flushed' | 'released'): void {
    const target = world.get(this.building);
    if (this.held !== 0 || this.charged !== 0) this.reconcilePower(world, target, 0);
    world.emit({ type: 'tapEnded', building: this.building, owner: target?.owner ?? 0, by: this.obj.owner, reason });
    this.building = 0;
    this.held = 0;
    this.charged = 0;
    this.nextEffectTick = 0;
    this.nextMarkTick = 0;
    this.marked = false;
  }

  killSelf(world: World): void {
    const me = this.obj;
    world.kill(me.id, { damage: makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: DEATH_NORMAL, amount: 0 }), killer: null });
  }

  writeHash(h: HashWriter): void {
    if (this.building === 0) {
      h.i32(-1);
      return;
    }
    h.i32(this.building);
    h.u32(this.since);
    h.u32(this.nextEffectTick);
    h.u32(this.nextMarkTick);
    h.bool(this.marked);
    if (this.cfg.effect === 'power') h.i32(this.held);
  }
}

export const tapFactory: ComponentFactory = {
  type: 'tap',
  phase: 'normal',
  status: 'ported',
  create(obj, config, ctx): Component {
    return new TapBody(moduleKey(obj, ctx, 'tap'), obj, config as TapRunConfig);
  },
};

export const tapFactories: readonly ComponentFactory[] = [tapFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(TapBody);
