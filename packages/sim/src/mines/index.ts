// Mines (docs/components/mines.md): `minefield` (EA `MinefieldBehavior`, MinefieldBehavior.cpp:107-640) and `generateMinefield` (`GenerateMinefieldBehavior`, GenerateMinefieldBehavior.cpp:113-502).
//
// A mine object is a patch of several "virtual mines": `NumVirtualMines` detonations before it is spent, tied to its health (health = virtual mines left / total of the maximum). An enemy or
// neutral object that touches it (the collide pass) sets one off - the `DetonationWeapon` goes off at the point of the footprint nearest the victim, a virtual mine and its share of health
// are spent - and the same victim has to move `RepeatDetonateMoveThresh` before it can set off another. A mine that `Regenerates` heals back (the object's auto-heal module) and rearms;
// one that does not is destroyed with its last virtual mine. Mines made by a structure (`StopsRegenAfterCreatorDies`) rot away at `DegenPercentPerSecondAfterCreatorDies` once the creator is gone.
// Mine-clearers (an object attacking with an anti-mine `disarm` weapon at a target) are immune while they work and for two ticks after. `disarm()` spends every virtual mine of a regenerating mine at
// once (its health goes to 0.1) and destroys any other; a fresh mine "scoots" from its creator to its place over `ScootFromStartingPointTime` and cannot detonate meanwhile.
//
// A structure with `generateMinefield` puts mines around it when its upgrade arrives (`Upgrade_ChinaMines`) or when it dies (`GenerateOnlyOnDeath`: the cluster mines bomb): with SmartBorder,
// rings of mines (circular or rectangular around the footprint) out to `DistanceAroundObject`; otherwise a border around the footprint expanded by that distance, or a scatter over it. A mine is
// not placed in water, on a cliff or where a third of its footprint would lie under a structure. An upgraded field (`Upgrade_ChinaEMPMines`) replaces its mines with the upgraded type.
// Deviations: `RandomJitter` is not in the gen.rules/4 config (0); scoot on a bridge layer is not ported; the GenerationFX and the mine's drawables are presentation.

import { PATH_CELL_CLIFF, SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, HashWriter, Geometry, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { computeBonus } from '../combat/bonuses';
import { makeDamageInfo, DAMAGE_UNRESISTABLE } from '../combat/damage';
import { dealWeaponDamage } from '../combat/radiusDamage';
import type { CombatService } from '../combat/runtime';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { expandFootprint } from '../construction/geom';
import { geomCollides } from '../construction/geom';
import { cellTypeAt, terrainOf } from '../construction/queries';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { PI, cos, sin } from '../math/dmath';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import { persistClasses, withState } from '../persist/registry';

const f = Math.fround;
/** Detonation never puts a mine's health below this: it probably regenerates (MinefieldBehavior.cpp:55). */
const MIN_HEALTH = 0.1;
const MAX_IMMUNITY = 3;
/** How often a regenerating mine checks that its creator still lives (`CreatorDeathCheckRate`, stock 1 s). */
const CREATOR_CHECK_TICKS = 30;

export interface MinefieldRuntimeConfig {
  detonationWeapon: string | null;
  detonatedBy: readonly string[];
  scootFromStartingPointTicks: number;
  repeatDetonateMoveThresh: number;
  numVirtualMines: number;
  regenerates: boolean;
  stopsRegenAfterCreatorDies: boolean;
  /** Percent of the maximum health drained per second after the creator dies (the INI's 3.33%, as 3.33). */
  degenPercentPerSecondAfterCreatorDies: number;
}

interface Immune { id: ObjectId; collideTime: number }
interface Detonator { id: ObjectId; x: number; y: number; z: number }

/** What a mine object offers the rest of the engine. */
export interface MineModule {
  /** EA `LandMineInterface::disarm`. */
  disarm(): void;
  /** EA `setScootParms`. */
  setScootParms(start: Vec3, end: Vec3): void;
  virtualMinesLeft(): number;
}

class Minefield implements Component, MineModule {
  readonly type = 'minefield';
  private remaining: number;
  private nextDeathCheck = 0;
  private scootFramesLeft = 0;
  private scootVel: Vec3 = { x: 0, y: 0, z: 0 };
  private scootAccel: Vec3 = { x: 0, y: 0, z: 0 };
  private detonators: Detonator[] = [];
  private ignoreDamage = false;
  private regenerates: boolean;
  private draining = false;
  private immunes: Immune[] = [];
  private world: World | undefined;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: MinefieldRuntimeConfig) {
    this.remaining = cfg.numVirtualMines;
    this.regenerates = cfg.regenerates;
    setStatus(obj.status, 'noAttackFromAi'); // "mines aren't auto-acquirable"
  }

  onCreate(ctx: Ctx): void {
    this.world = ctx.world;
  }

  virtualMinesLeft(): number {
    return this.remaining;
  }

  // ---- the collide pass ----

  onCollide(ctx: Ctx, other: SimObject): void {
    const world = ctx.world;
    const me = this.obj;
    const cfg = this.cfg;
    const now = ctx.tick;
    if (hasStatus(other.status, 'dying') || hasStatus(other.status, 'destroyed')) return;
    if (this.remaining === 0) return;
    // "is this guy in our immune list? NOTE: must always do this check FIRST so that 'collideTime' is updated"
    const imm = this.immunes.find((i) => i.id === other.id);
    if (imm !== undefined) {
      imm.collideTime = now;
      return;
    }
    // infantry + dozer = worker
    if (other.template.kinds.includes('infantry') && other.template.kinds.includes('dozer')) return;
    const rel = world.relationship(me.owner, other.owner);
    if (!cfg.detonatedBy.includes(rel)) return;
    if (this.scootFramesLeft > 0) return; // are we active?
    // things that are in the process of clearing mines are immune to mine detonation, as long as they keep colliding
    if (isClearingMines(other)) {
      if (this.immunes.length < MAX_IMMUNITY) {
        this.immunes.push({ id: other.id, collideTime: now });
        world.wake(me, this);
      }
      return;
    }
    // if we detonated another one nearby, the victim has to move a little bit to detonate another one
    const known = this.detonators.find((d) => d.id === other.id);
    if (known !== undefined) {
      const d2 = ((other.pos.x - known.x) * (other.pos.x - known.x)) + ((other.pos.y - known.y) * (other.pos.y - known.y)) + ((other.pos.z - known.z) * (other.pos.z - known.z));
      if (d2 <= cfg.repeatDetonateMoveThresh * cfg.repeatDetonateMoveThresh) return; // too close: punt for now
      known.x = other.pos.x; known.y = other.pos.y; known.z = other.pos.z;
    } else {
      this.detonators.push({ id: other.id, x: other.pos.x, y: other.pos.y, z: other.pos.z });
    }
    const at = clipToFootprint(me, other.pos);
    this.detonateOnce(world, at, other.id);
  }

  /** `detonateOnce(position)`. */
  private detonateOnce(world: World, position: Vec3, victim: ObjectId | null): void {
    const me = this.obj;
    const cfg = this.cfg;
    if (cfg.detonationWeapon !== null) {
      const rt = (world.services.combat as CombatService).runtime;
      const def = rt.data.weapon(cfg.detonationWeapon);
      if (def !== undefined) {
        dealWeaponDamage(world, {
          weapon: def, bonus: computeBonus(rt.data.globalBonuses, def, new Set()), sourceId: me.id, sourcePlayer: me.owner, victimId: null, pos: position, selfIds: [me.id],
        });
      }
    }
    world.emit({ type: 'mineDetonated', mine: me.id, victim });
    if (this.remaining > 0) this.remaining--;
    if (!this.regenerates && this.remaining === 0) {
      world.destroy(me.id);
    } else {
      this.syncHealthDown(world);
    }
    this.markSpent();
    world.wake(me, this);
  }

  /** Health follows the virtual mines left: down to (left / total) of the maximum, never below MIN_HEALTH. */
  private syncHealthDown(world: World): void {
    const body = bodyOf(this.obj);
    if (body === undefined) return;
    const percent = this.remaining / this.cfg.numVirtualMines;
    let desired = percent * body.maxHealth;
    if (desired < MIN_HEALTH) desired = MIN_HEALTH;
    const amount = body.health - desired;
    if (amount > 0) {
      this.ignoreDamage = true;
      // "can't use internalChangeHealth, AutoHeal won't work unless we go through the normal damage stuff"
      body.attemptDamage(makeDamageInfo({ source: this.obj.id, sourcePlayer: this.obj.owner, damageType: DAMAGE_UNRESISTABLE, deathType: 'none', amount }));
      this.ignoreDamage = false;
    }
    void world;
  }

  private markSpent(): void {
    setCondition(this.obj.conditions, 'rubble', this.remaining === 0);
    setStatus(this.obj.status, 'masked', this.remaining === 0);
  }

  // ---- damage and healing keep the virtual mines in step with the health ----

  onDamage(ctx: Ctx, info: DamageInfo): void {
    if (this.ignoreDamage) return;
    this.followHealth(ctx.world, info.damageType === 'healing' ? 'floor' : 'ceil', info);
  }

  /** The loop of `onDamage`: detonate as many times as it takes for the virtual mines to match the health. */
  private followHealth(world: World, round: 'floor' | 'ceil', info: DamageInfo | null): void {
    const body = bodyOf(this.obj);
    if (body === undefined) return;
    const total = this.cfg.numVirtualMines;
    for (let guard = 0; guard < total + 2; guard++) {
      const expectedF = (total * body.health) / body.maxHealth;
      let expected = round === 'floor' ? Math.floor(expectedF) : Math.ceil(expectedF);
      if (expected > total) expected = total;
      if (this.remaining < expected) {
        this.remaining = expected;
      } else if (this.remaining > expected) {
        if (this.draining && info !== null && info.source === this.obj.id && info.damageType === DAMAGE_UNRESISTABLE) this.remaining--; // "don't detonate, just ditch a mine"
        else this.detonateOnce(world, { x: this.obj.pos.x, y: this.obj.pos.y, z: this.obj.pos.z }, null);
      } else break;
    }
    if (this.remaining === 0) {
      // "if someone did weapon damage they may have nuked our health to zero, which would be bad if we regen. prevent this"
      if (this.regenerates && body.health < MIN_HEALTH) body.changeHealth(MIN_HEALTH - body.health);
    }
    this.markSpent();
    world.wake(this.obj, this);
  }

  onDie(ctx: Ctx): void {
    ctx.world.destroy(this.obj.id);
  }

  // ---- disarm and scoot ----

  disarm(): void {
    const world = this.world as World;
    if (!this.regenerates) {
      world.destroy(this.obj.id);
      return;
    }
    const body = bodyOf(this.obj);
    if (body !== undefined) {
      const amount = body.health - MIN_HEALTH;
      this.ignoreDamage = true;
      body.attemptDamage(makeDamageInfo({ source: this.obj.id, sourcePlayer: this.obj.owner, damageType: DAMAGE_UNRESISTABLE, deathType: 'none', amount }));
      this.ignoreDamage = false;
    }
    this.remaining = 0;
    this.markSpent();
    world.wake(this.obj, this);
  }

  setScootParms(start: Vec3, end: Vec3): void {
    const world = this.world as World;
    const me = this.obj;
    let time = this.cfg.scootFromStartingPointTicks;
    const ground = terrainOf(world)?.heightAt(end.x, end.y) ?? end.z;
    const endOnGround = { x: end.x, y: end.y, z: ground };
    if (start.z > endOnGround.z) {
      const fall = Math.ceil(Math.sqrt((2 * (start.z - endOnGround.z)) / Math.abs(world.gameData.gravity)));
      if (time < fall) time = fall; // "we can scoot after we land, but don't want to stop scooting before we land"
    }
    if (time === 0) {
      me.pos.x = endOnGround.x; me.pos.y = endOnGround.y; me.pos.z = endOnGround.z;
      this.scootFramesLeft = 0;
      world.services.partition.update(me);
      return;
    }
    const dx = endOnGround.x - start.x;
    const dy = endOnGround.y - start.y;
    const dz = endOnGround.z - start.z;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= 0.1 && Math.abs(dz) <= 0.1) {
      me.pos.x = endOnGround.x; me.pos.y = endOnGround.y; me.pos.z = endOnGround.z;
      this.scootFramesLeft = 0;
      world.services.partition.update(me);
      return;
    }
    // x = x0 + v t + a t^2 / 2, so a = 2 (dx - v t) / t^2, with v t = dist / t * t
    const speed = dist / time;
    const accel = Math.abs((2 * (dist - speed * time)) / (time * time));
    const nx = dist <= 0.1 ? 0 : dx / dist;
    const ny = dist <= 0.1 ? 0 : dy / dist;
    this.scootVel = { x: nx * speed, y: ny * speed, z: 0 };
    this.scootAccel = { x: -nx * accel, y: -ny * accel, z: world.gameData.gravity };
    me.pos.x = start.x; me.pos.y = start.y; me.pos.z = start.z;
    this.scootFramesLeft = time;
    world.services.partition.update(me);
    world.wake(me, this);
  }

  // ---- the update ----

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    const cfg = this.cfg;
    const now = ctx.tick;
    this.world = world;

    if (this.scootFramesLeft > 0) {
      this.scootVel = { x: this.scootVel.x + this.scootAccel.x, y: this.scootVel.y + this.scootAccel.y, z: this.scootVel.z + this.scootAccel.z };
      const x = me.pos.x + this.scootVel.x;
      const y = me.pos.y + this.scootVel.y;
      let z = me.pos.z + this.scootVel.z;
      const ground = terrainOf(world)?.heightAt(x, y) ?? 0;
      if (z < ground || this.scootFramesLeft <= 1) z = ground;
      me.pos.x = x; me.pos.y = y; me.pos.z = z;
      world.services.partition.update(me);
      this.scootFramesLeft--;
    }

    // expired immunities: gone, or two ticks since they last touched us
    this.immunes = this.immunes.filter((i) => world.get(i.id) !== undefined && now <= i.collideTime + 2);

    // a regenerating mine of a structure's field goes when the structure does
    if (now >= this.nextDeathCheck && this.regenerates && cfg.stopsRegenAfterCreatorDies) {
      this.nextDeathCheck = now + CREATOR_CHECK_TICKS;
      if (me.producer !== null) {
        const producer = world.get(me.producer);
        if (producer === undefined || hasStatus(producer.status, 'dying') || hasStatus(producer.status, 'destroyed') || (bodyOf(producer)?.health ?? 1) <= 0) {
          this.regenerates = false;
          this.draining = true;
        }
      }
    }
    if (this.draining) {
      const body = bodyOf(me);
      if (body !== undefined) {
        // drains `DegenPercentPerSecondAfterCreatorDies` of the maximum health a second, as unresistable damage from itself
        const info = makeDamageInfo({ source: me.id, sourcePlayer: me.owner, damageType: DAMAGE_UNRESISTABLE, deathType: 'normal', amount: (body.maxHealth * (cfg.degenPercentPerSecondAfterCreatorDies / 100)) / 30 });
        body.attemptDamage(info);
        this.followHealth(world, 'ceil', info);
      }
    } else if (this.regenerates && this.remaining < cfg.numVirtualMines) {
      this.followHealth(world, 'floor', null); // the auto-heal module healed it: virtual mines come back with the health
    }

    // calcSleepTime
    if (this.draining || this.scootFramesLeft > 0 || this.immunes.length > 0) return 1;
    if (this.regenerates && this.remaining < cfg.numVirtualMines) return 1;
    if (this.regenerates && cfg.stopsRegenAfterCreatorDies) return Math.max(1, this.nextDeathCheck - now);
    return SLEEP_FOREVER;
  }

  writeHash(h: HashWriter): void {
    h.u32(this.remaining);
    h.f64(this.nextDeathCheck);
    h.u32(this.scootFramesLeft);
    h.f64(this.scootVel.x); h.f64(this.scootVel.y); h.f64(this.scootVel.z);
    h.f64(this.scootAccel.x); h.f64(this.scootAccel.y); h.f64(this.scootAccel.z);
    h.bool(this.ignoreDamage);
    h.bool(this.regenerates);
    h.bool(this.draining);
    h.u32(this.detonators.length);
    for (const d of this.detonators) { h.u32(d.id); h.f64(d.x); h.f64(d.y); h.f64(d.z); }
    h.u32(this.immunes.length);
    for (const i of this.immunes) { h.u32(i.id); h.f64(i.collideTime); }
  }
}

/** EA `AIUpdateInterface::isClearingMines`: attacking with an anti-mine weapon (a `disarm` weapon in the current set) at a target. */
export function isClearingMines(o: SimObject): boolean {
  const ai = o.slots.ai;
  if (ai === undefined) return false;
  const state = ai.stateName();
  if (state !== 'attackObject') return false;
  const w = weaponsOf(o);
  if (w === undefined) return false;
  return (['primary', 'secondary', 'tertiary'] as const).some((s) => w.def(s)?.damageType === 'disarm');
}

/** `GeometryInfo::clipPointToFootprint`: the point of the footprint nearest `p` (a box is not turned by the yaw, as in EA). */
function clipToFootprint(o: SimObject, p: Vec3): Vec3 {
  const g = o.geometry;
  if (g.shape === 'box') {
    return { x: Math.min(o.pos.x + g.majorRadius, Math.max(o.pos.x - g.majorRadius, p.x)), y: Math.min(o.pos.y + g.minorRadius, Math.max(o.pos.y - g.minorRadius, p.y)), z: p.z };
  }
  const dx = p.x - o.pos.x;
  const dy = p.y - o.pos.y;
  const r = Math.sqrt(dx * dx + dy * dy);
  if (r > g.majorRadius) {
    const ratio = g.majorRadius / r;
    return { x: o.pos.x + dx * ratio, y: o.pos.y + dy * ratio, z: p.z };
  }
  return { x: p.x, y: p.y, z: p.z };
}

/** The mine module of an object (a `minefield` component). */
export function mineOf(o: SimObject): (Component & MineModule) | undefined {
  return o.components.find((c) => c.type === 'minefield') as (Component & MineModule) | undefined;
}

// ---- generateMinefield -----------------------------------------------------------------------------------------------------

export interface GenerateMinefieldRuntimeConfig extends MuxConfig {
  mineName: string | null;
  upgradedMineName: string | null;
  upgradable: boolean;
  upgradedTriggeredBy: readonly string[];
  distanceAroundObject: number;
  minesPerSquareFoot: number;
  randomized: boolean;
  smartBorder: boolean;
  smartBorderSkipInterior: boolean;
  alwaysCircular: boolean;
  generateOnlyOnDeath: boolean;
}

/** `GeometryInfo` operations the placement uses, on a plain `Geometry` (position is the creator's, the footprint is flat). */
const circleBound = (g: Geometry): number => (g.shape === 'box' ? Math.sqrt(g.majorRadius * g.majorRadius + g.minorRadius * g.minorRadius) : g.majorRadius);
const asCylinder = (r: number): Geometry => ({ shape: 'cylinder', majorRadius: r, minorRadius: r, height: 1 });

export const generateMinefieldFactory: ComponentFactory = upgradeFactory<GenerateMinefieldRuntimeConfig>('generateMinefield', (obj, cfg, world) => {
  const st = {
    generated: false,
    upgraded: false,
    target: null as Vec3 | null,
    mineList: [] as ObjectId[],
    placed: 0,
  };

  const targetPos = (): Vec3 => st.target ?? obj.pos;

  /** `placeMineAt`: null when the spot is water, a cliff or under a structure. */
  const placeMineAt = (pt: Vec3, mineId: string): SimObject | null => {
    const template = world.content.template(mineId);
    if (template === undefined) return null;
    const terrain = terrainOf(world);
    if (terrain?.isUnderWater(pt.x, pt.y) === true) return null;
    if (cellTypeAt(world, pt.x, pt.y) === PATH_CELL_CLIFF) return null;
    const orient = world.rng.real(-PI, PI);
    // "if the mine will be 'mostly' under a structure, don't place it": the central third of its radius against any structure
    const mineRadius = circleBound(template.geometry);
    const probe = expandFootprint(template.geometry, mineRadius * -(1 - 0.33));
    for (const o of world.services.partition.inRange({ x: pt.x, y: pt.y, z: 0 }, 400, 'center2d')) {
      if (!o.template.kinds.includes('structure') || hasStatus(o.status, 'destroyed')) continue;
      if (geomCollides(pt.x, pt.y, probe, orient, o.pos.x, o.pos.y, o.geometry, o.yaw)) return null;
    }
    const mine = world.create(mineId, obj.owner, pt, orient, { producer: obj.id });
    world.buildComplete(mine);
    mineOf(mine)?.setScootParms(obj.pos, pt);
    st.placed++;
    if (cfg.upgradable) st.mineList.push(mine.id);
    return mine;
  };

  const groundAt = (x: number, y: number): number => terrainOf(world)?.heightAt(x, y) ?? 0;

  const alongLine = (a: Vec3, b: Vec3, mineId: string, skipOneAtStart: boolean): void => {
    const template = world.content.template(mineId) as NonNullable<ReturnType<World['content']['template']>>;
    const dx = f(b.x - a.x);
    const dy = f(b.y - a.y);
    const len = f(Math.sqrt(f(f(dx * dx) + f(dy * dy))));
    const mineRadius = circleBound(template.geometry);
    const diameter = f(mineRadius * 2);
    let n = Math.ceil(f(len / diameter));
    if (n < 1) n = 1;
    const inc = f(len / n);
    for (let place = skipOneAtStart ? inc : 0; place <= len; place = f(place + inc)) {
      const x = f(a.x + f(f(place * dx) / len));
      const y = f(a.y + f(f(place * dy) / len));
      // `offsetBySmallRandomAmount(pt, mineJitter)` with a jitter of 0 still draws twice (GameLogicRandomValueReal(-0, 0))
      world.rng.real(0, 0);
      world.rng.real(0, 0);
      placeMineAt({ x, y, z: groundAt(x, y) }, mineId);
      if (inc === 0) break;
    }
  };

  const aroundRect = (pos: Vec3, major: number, minor: number, mineId: string): void => {
    const c = cos(obj.yaw);
    const s = sin(obj.yaw);
    const corner = (mx: number, my: number): Vec3 => ({ x: f(pos.x + mx * c - my * s), y: f(pos.y + mx * s + my * c), z: pos.z });
    const pts = [corner(major, minor), corner(-major, minor), corner(-major, -minor), corner(major, -minor)];
    alongLine(pts[0] as Vec3, pts[1] as Vec3, mineId, true);
    alongLine(pts[1] as Vec3, pts[2] as Vec3, mineId, true);
    alongLine(pts[2] as Vec3, pts[3] as Vec3, mineId, true);
    alongLine(pts[3] as Vec3, pts[0] as Vec3, mineId, true);
  };

  const aroundCircle = (pos: Vec3, radius: number, mineId: string): void => {
    const template = world.content.template(mineId) as NonNullable<ReturnType<World['content']['template']>>;
    const circum = f(f(2 * PI) * radius);
    const mineRadius = circleBound(template.geometry);
    let n = Math.ceil(f(circum / f(mineRadius * 2)));
    if (n < 1) n = 1;
    const inc = f(f(2 * PI) / n);
    const lim = f(f(2 * PI) - f(inc * 0.5));
    for (let angle = 0; angle < lim; angle = f(angle + inc)) {
      const x = f(pos.x + f(radius * cos(angle)));
      const y = f(pos.y + f(radius * sin(angle)));
      world.rng.real(0, 0);
      world.rng.real(0, 0);
      placeMineAt({ x, y, z: groundAt(x, y) }, mineId);
    }
  };

  const inFootprint = (geom: Geometry, mineId: string): void => {
    const template = world.content.template(mineId) as NonNullable<ReturnType<World['content']['template']>>;
    const area = geom.shape === 'box' ? 4 * geom.majorRadius * geom.minorRadius : PI * circleBound(geom) * circleBound(geom);
    let n = Math.ceil(cfg.minesPerSquareFoot * area);
    if (n < 1) n = 1;
    const centre = targetPos();
    const made: SimObject[] = [];
    const minDist2 = ((circleBound(template.geometry) * 2) * (circleBound(template.geometry) * 2));
    for (let i = 0; i < n; i++) {
      let pt: Vec3 = { x: 0, y: 0, z: 0 };
      let retry = 100;
      do {
        if (geom.shape === 'box') pt = { x: world.rng.real(-geom.majorRadius, geom.majorRadius), y: world.rng.real(-geom.minorRadius, geom.minorRadius), z: 0 };
        else {
          let d2: number;
          do {
            pt = { x: world.rng.real(-geom.majorRadius, geom.majorRadius), y: world.rng.real(-geom.majorRadius, geom.majorRadius), z: 0 };
            d2 = pt.x * pt.x + pt.y * pt.y;
          } while (d2 > geom.majorRadius * geom.majorRadius);
        }
        pt = { x: pt.x + centre.x, y: pt.y + centre.y, z: pt.z + centre.z };
        retry--;
      } while (made.some((m) => ((m.pos.x - pt.x) * (m.pos.x - pt.x)) + ((m.pos.y - pt.y) * (m.pos.y - pt.y)) < minDist2) && retry > 0);
      if (pointInFootprint(obj.geometry, centre, pt)) continue;
      const mine = placeMineAt(pt, mineId);
      if (mine !== null) made.push(mine);
    }
  };

  const placeMines = (): void => {
    if (st.generated) return;
    st.generated = true;
    const mineId = st.upgraded ? cfg.upgradedMineName : cfg.mineName;
    if (mineId === null || mineId === undefined) return;
    const template = world.content.template(mineId);
    if (template === undefined) return;
    const centre = targetPos();
    if (cfg.smartBorder) {
      let geom = { ...obj.geometry };
      if (!cfg.smartBorderSkipInterior) {
        geom = { ...template.geometry };
        placeMineAt({ x: centre.x, y: centre.y, z: centre.z }, mineId);
      }
      if (cfg.alwaysCircular) geom = asCylinder(circleBound(geom));
      const mineRadius = circleBound(template.geometry);
      geom = expandFootprint(geom, mineRadius);
      let guard = 0;
      do {
        if (geom.shape === 'box' && !cfg.alwaysCircular) aroundRect(centre, geom.majorRadius, geom.minorRadius, mineId);
        else aroundCircle(centre, geom.majorRadius, mineId);
        geom = expandFootprint(geom, mineRadius * 2);
      } while (circleBound(geom) < cfg.distanceAroundObject && ++guard < 64);
    } else {
      let geom = expandFootprint({ ...obj.geometry }, cfg.distanceAroundObject);
      if (cfg.alwaysCircular) geom = asCylinder(circleBound(geom));
      // "borderOnly" is the EA default and the gen.rules/4 config has no field for turning it off: the scatter over the footprint is reachable only by a field that says `randomized`
      if (cfg.randomized) inFootprint(geom, mineId);
      else if (geom.shape === 'box' && !cfg.alwaysCircular) aroundRect(centre, geom.majorRadius, geom.minorRadius, mineId);
      else aroundCircle(centre, geom.majorRadius, mineId);
    }
  };

  const hasUpgrade = (u: string): boolean => obj.upgrades.has(u) || world.players[obj.owner]?.upgrades.has(u) === true;

  return withState({
    apply(): void {
      placeMines(); // upgradeImplementation
    },
    hash(h: HashWriter): void {
      h.bool(st.generated);
      h.bool(st.upgraded);
      h.bool(st.target !== null);
      h.f64(st.target?.x ?? 0);
      h.f64(st.target?.y ?? 0);
      h.u32(st.placed);
      h.u32(st.mineList.length);
      for (const id of st.mineList) h.u32(id);
    },
    members: {
      ...({ setMinefieldTarget(p: Vec3 | null): void { st.target = p === null ? null : { x: p.x, y: p.y, z: p.z }; } } as Record<string, unknown>),
      onDie(): void {
        if (cfg.generateOnlyOnDeath) placeMines();
      },
      awaitsUpgrade(upgrade: string): boolean {
        return cfg.upgradable && !st.generated && !st.upgraded && cfg.upgradedTriggeredBy.includes(upgrade);
      },
      /** The upgraded mines (EMP) are bought after the first field is laid: the mux has fired by then, so `wouldUpgrade` alone would grey that button. */
      acceptsUpgrade(upgrade: string): boolean {
        return cfg.upgradable && st.generated && !st.upgraded && cfg.upgradedTriggeredBy.includes(upgrade);
      },
      /** Replaces the field with the upgraded mines once `UpgradedTriggeredBy` is owned. */
      update(ctx: UpdateContext): Sleep {
        void ctx;
        if (st.upgraded || !cfg.upgradable) return SLEEP_FOREVER;
        if (st.generated && cfg.upgradedTriggeredBy.some(hasUpgrade)) {
          st.upgraded = true;
          for (const id of st.mineList) {
            const m = world.get(id);
            if (m !== undefined) world.destroy(m.id);
          }
          st.mineList = [];
          st.generated = false;
          placeMines();
        }
        return 1;
      },
    },
  }, st);
});

/** `GeometryInfo::isPointInFootprint`. */
function pointInFootprint(g: Geometry, centre: Vec3, p: Vec3): boolean {
  if (g.shape === 'box') return centre.x - g.majorRadius <= p.x && p.x <= centre.x + g.majorRadius && centre.y - g.minorRadius <= p.y && p.y <= centre.y + g.minorRadius;
  return Math.sqrt(((p.x - centre.x) * (p.x - centre.x)) + ((p.y - centre.y) * (p.y - centre.y))) <= g.majorRadius;
}

export const minefieldFactory: ComponentFactory = {
  type: 'minefield',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => new Minefield(moduleKey(obj, ctx, 'minefield'), obj, config as MinefieldRuntimeConfig),
};

export const minesFactories: readonly ComponentFactory[] = [generateMinefieldFactory, minefieldFactory];

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(Minefield);
