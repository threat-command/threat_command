// Bridges as objects (Milestone 3b; docs/components/bridges.md). EA `BridgeBehavior`, `BridgeTowerBehavior`, `BridgeScaffoldBehavior`.
//
//   - `bridge` is the module of the bridge object: the `GenericBridge` the map code creates for each bridge point pair, or a landmark bridge placed as an object (the
//     bridge is then built from the object's box when it is created, `Bridge::Bridge(Object*)`, and gets its four corner towers). It carries the layer's damage state to the
//     pathfinder (a bridge in rubble is closed, everything standing on it dies), passes damage on to the towers, and raises the repair scaffold.
//   - `bridgeTower` is a corner object: damage and healing done to one are done to the bridge and the other three in the same proportion.
//   - `bridgeScaffold` is one piece of the scaffold: it rises out of the ground, slides along the deck to its place, and goes back the same way when the repair is done.
//
// Deviations from EA, all reasoned in docs/components/bridges.md: (1) the Zero Hour build made every map-placed bridge indestructible (`GenericBridge` has an immortal body,
// `no_BRIDGE_TOWERS` leaves it without towers) and cut player repair (`ActionManager::canRepairObject` refuses bridges and towers); this port keeps the mechanisms working for
// landmark bridges and objects with a real body, and the dozer's repair is switched on by `GameData.bridgeRepair` (default true). (2) The scaffold comes down when the repair
// task ends (WorkerAIUpdate.cpp:855; the DozerAIUpdate call is commented out in the shipped source, which would leave the bridge closed for ever). (3) Everything on a bridge that
// goes to rubble dies with unresistable damage and the `splatted` death (EA: `DAMAGE_FALLING`, which armour could in principle scale). (4) The bridge's death effects (FX lists,
// OCLs such as the Tsing Ma tank column) are presentation or scripted content and are not played.

import type { Component, ComponentFactory, Ctx, CreateContext, DamageInfo, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { SLEEP_FOREVER } from '../contracts';
import { makeDamageInfo } from '../combat/damage';
import { HUGE_DAMAGE_AMOUNT } from '../combat/radiusDamage';
import { moduleKey } from '../combat/slots';
import { hasStatus, setCondition, setStatus } from '../core/status';
import { atan2, cos, sin } from '../math/dmath';
import type { WorldTerrain } from '../map/terrain';
import { pathfinderOf } from '../construction/queries';
import { LAYER_Z_CLOSE_ENOUGH } from './geometry';
import type { Bridge } from './set';
import { persistClasses } from '../persist/registry';
import { objectExt, setObjectExt } from '../core/objects';

// ── access ────────────────────────────────────────────────────────────────────────────────────

export const BRIDGE_TOWER_TYPES = ['fromLeft', 'fromRight', 'toLeft', 'toRight'] as const;
export type BridgeTowerType = (typeof BRIDGE_TOWER_TYPES)[number];

/** What the dozer and the AI need of a bridge object (EA `BridgeBehaviorInterface`). */
export interface BridgeController {
  readonly object: SimObject;
  /** Object ids of the four towers in `BRIDGE_TOWER_TYPES` order, 0 for none. */
  readonly towers: readonly ObjectId[];
  readonly bridge: Bridge | undefined;
  scaffoldPresent(): boolean;
  /** EA `isScaffoldInMotion`: a piece is still rising, sliding or sinking, so the dozer cannot repair yet. */
  isScaffoldInMotion(): boolean;
  /** EA `createScaffolding`: raise the repair scaffold and close the bridge. A no-op when it is up. */
  createScaffolding(): void;
  /** EA `removeScaffolding`: send every piece back; the bridge opens again unless it is in rubble. */
  removeScaffolding(): void;
}

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own controller
const controllers = new WeakMap<SimObject, BridgeController>();
/** A tower's bridge and corner, on the tower (`SimObject.ext`, save/load stage 2: set when the bridge makes it, so a checkpoint keeps it). */
const TOWER_LINK = 'bridge.towerLink';
const towerLinkOf = (tower: SimObject): { bridge: ObjectId; type: BridgeTowerType } | undefined => objectExt(tower, TOWER_LINK);

export const bridgeControllerOf = (o: SimObject | undefined): BridgeController | undefined => (o === undefined ? undefined : controllers.get(o));
/** The bridge object a tower belongs to, or 0. */
export const bridgeOfTower = (tower: SimObject): ObjectId => towerLinkOf(tower)?.bridge ?? 0;

/**
 * The object whose health a repair of `obj` restores: a bridge tower stands for its bridge (the towers have an immortal body of 1 hit point that is always full, so the repair
 * of a bridge is measured and done on the bridge's own body, and the bridge passes it on to the towers).
 */
export function repairedObject(world: World, obj: SimObject): SimObject {
  if (!obj.template.kinds.includes('bridgeTower')) return obj;
  return world.get(bridgeOfTower(obj)) ?? obj;
}

const terrainOf = (world: World): WorldTerrain | null => {
  try {
    const t = world.services.terrain as Partial<WorldTerrain>;
    return t.bridges === undefined ? null : (t as WorldTerrain);
  } catch {
    return null;
  }
};

const isBridgeKind = (o: SimObject | undefined): boolean => o !== undefined && (o.template.kinds.includes('bridge') || o.template.kinds.includes('bridgeTower'));

// ── the bridge module ─────────────────────────────────────────────────────────────────────────

export interface BridgeRuntimeConfig {
  lateralScaffoldSpeedPerTick?: number;
  verticalScaffoldSpeedPerTick?: number;
}

class BridgeBehavior implements Component, BridgeController {
  readonly type = 'bridge';
  readonly towers: ObjectId[] = [0, 0, 0, 0];
  private scaffold: ObjectId[] = [];

  constructor(readonly key: string, readonly object: SimObject, private readonly world: World, private readonly cfg: BridgeRuntimeConfig) {
    controllers.set(object, this);
  }

  get bridge(): Bridge | undefined {
    return terrainOf(this.world)?.bridges.forObject(this.object.id);
  }

  scaffoldPresent(): boolean {
    return this.bridge?.scaffoldPresent === true;
  }

  // ---- creation ----

  onCreate(_ctx: Ctx): void {
    const terrain = terrainOf(this.world);
    if (terrain === null) return;
    const set = terrain.bridges;
    const o = this.object;
    // a bridge the map code placed was registered with the terrain and the pathfinder already: this object is its stand-in
    if (set.pendingObject !== null) {
      set.pendingObject.objectId = o.id;
      set.pendingObject = null;
      return;
    }
    if (!o.template.kinds.includes('landmarkBridge')) return;
    // a landmark bridge: the deck is the object's box, flat at the object's height
    const b = set.addLandmark(o.template.id, o.pos, cos(o.yaw), sin(o.yaw), o.geometry.majorRadius, o.geometry.minorRadius);
    b.objectId = o.id;
    pathfinderOf(this.world)?.addBridge(b);
    this.createTowers(b);
  }

  /** `Bridge::Bridge(Object*)`: one tower at each corner, pulled a half tower inside along the end line. */
  private createTowers(b: Bridge): void {
    const info = this.world.map.bridgeTemplates?.[this.object.template.id];
    if (info === undefined) return;
    const c = b.corners;
    let vx = c.toLeft.x - c.toRight.x;
    let vy = c.toLeft.y - c.toRight.y;
    const len = Math.sqrt(vx * vx + vy * vy);
    if (len > 0) {
      vx /= len;
      vy /= len;
    }
    const corners: Record<BridgeTowerType, Vec3> = { fromLeft: c.fromLeft, fromRight: c.fromRight, toLeft: c.toLeft, toRight: c.toRight };
    BRIDGE_TOWER_TYPES.forEach((type, i) => {
      const id = info.towers[type];
      if (id === null) return;
      const template = this.world.content.template(id);
      if (template === undefined) return;
      const offset = template.geometry.majorRadius;
      const sign = type === 'fromLeft' || type === 'toLeft' ? 1 : -1;
      const p = corners[type];
      const yaw = this.object.yaw + (type === 'fromLeft' || type === 'fromRight' ? Math.PI : 0);
      const tower = this.world.create(id, this.object.owner, { x: p.x + sign * vx * offset, y: p.y + sign * vy * offset, z: p.z }, yaw);
      this.world.buildComplete(tower);
      setObjectExt(tower, TOWER_LINK, { bridge: this.object.id, type });
      this.towers[i] = tower.id;
    });
  }

  // ---- damage ----

  onDamage(_ctx: Ctx, info: DamageInfo): void {
    // damage from a tower or the bridge itself is the echo of a hit that has already been shared out
    const source = info.source === null ? undefined : this.world.get(info.source);
    if (isBridgeKind(source)) return;
    const body = this.object.slots.body;
    if (body === undefined) return;
    const pct = info.amount / body.maxHealth;
    for (const id of this.towers) {
      const t = this.world.get(id);
      const tb = t?.slots.body;
      if (t === undefined || tb === undefined) continue;
      tb.attemptDamage(makeDamageInfo({ source: this.object.id, sourcePlayer: info.sourcePlayer, damageType: info.damageType, deathType: info.deathType, amount: pct * tb.maxHealth }));
    }
  }

  onHealing(_ctx: Ctx, amount: number, source: ObjectId | null): void {
    const src = source === null ? undefined : this.world.get(source);
    if (src !== undefined && src.template.kinds.includes('bridgeTower')) return;
    const body = this.object.slots.body;
    if (body === undefined) return;
    const pct = amount / body.maxHealth;
    for (const id of this.towers) {
      const tb = this.world.get(id)?.slots.body;
      if (tb !== undefined) tb.heal(pct * tb.maxHealth, this.object.id);
    }
  }

  /** `BridgeBehavior::onBodyDamageStateChange` + `Bridge::updateDamageState`. */
  onDamageState(_ctx: Ctx, from: string, to: string): void {
    const terrain = terrainOf(this.world);
    const b = this.bridge;
    if (terrain === null || b === undefined) return;
    b.damage = to as Bridge['damage'];
    b.damageStateChanged = true;
    const pf = pathfinderOf(this.world);
    if (to === 'rubble') {
      pf?.changeBridgeState(b.layer, false);
      this.killEverythingOn(b);
      pf?.invalidateRoutes((x, y) => b.geometry.isPointOnBridge(x, y));
    }
    if (from === 'rubble') {
      // "coming back from the dead": the bridge object lives again
      setStatus(this.object.status, 'dying', false);
      setCondition(this.object.conditions, 'dying', false);
      // a scaffold that is up keeps the bridge closed; it opens when the scaffold is gone
      if (!b.scaffoldPresent) pf?.changeBridgeState(b.layer, true);
    }
  }

  /** "Don't consider the bridge health, it's already dead": all that was on the layer falls and dies. */
  private killEverythingOn(b: Bridge): void {
    const terrain = terrainOf(this.world) as WorldTerrain;
    const pf = pathfinderOf(this.world);
    for (const o of this.world.objects()) {
      if (o.pathLayer !== b.layer || o.id === this.object.id || hasStatus(o.status, 'destroyed')) continue;
      if (!terrain.bridges.interacts(o.pos.x, o.pos.y, o.pos.z, o.geometry.minorRadius, b.layer, false)) continue;
      this.world.damage(o.id, makeDamageInfo({ source: o.id, sourcePlayer: o.owner, damageType: 'unresistable', deathType: 'splatted', amount: HUGE_DAMAGE_AMOUNT }));
      if (pf !== null) pf.updateLayer(o, 0);
    }
  }

  onDie(_ctx: Ctx): void {
    for (const id of this.towers) {
      const tb = this.world.get(id)?.slots.body;
      if (tb !== undefined) tb.kill(this.object.id);
    }
  }

  // ---- the repair scaffold ----

  isScaffoldInMotion(): boolean {
    for (const id of this.scaffold) {
      const o = this.world.get(id);
      const s = o === undefined ? undefined : scaffoldPieces.get(o);
      if (s !== undefined && !s.still()) return true;
    }
    return false;
  }

  createScaffolding(): void {
    const b = this.bridge;
    if (b === undefined || b.scaffoldPresent) return;
    const info = this.world.map.bridgeTemplates?.[b.template];
    if (info === undefined || info.scaffold === null || info.scaffoldSupport === null) return;
    const st = this.world.content.template(info.scaffold);
    const ss = this.world.content.template(info.scaffoldSupport);
    if (st === undefined || ss === undefined) return;
    const spacing = st.geometry.majorRadius * 2;
    const scaffoldHeight = st.geometry.height;
    const supportHeight = ss.geometry.height;
    const c = b.corners;
    const mid = (p: Vec3, q: Vec3): Vec3 => ({ x: (p.x - q.x) / 2 + q.x, y: (p.y - q.y) / 2 + q.y, z: (p.z - q.z) / 2 + q.z });
    const leftStart = mid(c.fromLeft, c.fromRight);
    const rightStart = mid(c.toLeft, c.toRight);
    const leftAngle = atan2(rightStart.y - leftStart.y, rightStart.x - leftStart.x);
    const rightAngle = leftAngle + 2 * Math.PI;
    const vec = { x: rightStart.x - leftStart.x, y: rightStart.y - leftStart.y, z: rightStart.z - leftStart.z };
    const tileDistance = Math.sqrt(vec.x * vec.x + vec.y * vec.y + vec.z * vec.z);
    const numObjects = Math.ceil(tileDistance / spacing) + 1;
    const iterations = Math.ceil(numObjects / 2);
    const lv = norm3(vec);
    const rv = norm3({ x: -vec.x, y: -vec.y, z: -vec.z });
    const center = this.object.pos;
    const lateral = (this.cfg.lateralScaffoldSpeedPerTick ?? 1);
    const vertical = (this.cfg.verticalScaffoldSpeedPerTick ?? 1);
    // persist: transient - a counter within one scaffold build
    let created = 0;
    const piece = (templateId: string, angle: number, rise: Vec3, build: Vec3, centre: Vec3, sunken: number): void => {
      const fudge = 8;
      const start = { x: rise.x, y: rise.y, z: rise.z - sunken - fudge };
      const obj = this.world.create(templateId, this.object.owner, start, angle);
      this.world.buildComplete(obj);
      const s = scaffoldPieces.get(obj);
      if (s === undefined) return;
      s.setPositions(start, rise, build);
      s.setMotion('rise');
      const distBuild = len3({ x: build.x - rise.x, y: build.y - rise.y, z: build.z - rise.z });
      const distCenter = len3({ x: centre.x - rise.x, y: centre.y - rise.y, z: centre.z - rise.z });
      s.lateralSpeed = lateral * (distBuild / distCenter);
      s.verticalSpeed = vertical;
      this.scaffold.push(obj.id);
    };
    const column = (side: 'left' | 'right', i: number): void => {
      const rise = side === 'left' ? leftStart : rightStart;
      const v = side === 'left' ? lv : rv;
      const angle = side === 'left' ? leftAngle : rightAngle;
      // 0.1 on x so every piece has some distance to travel (EA)
      const build = { x: v.x * (spacing * i) + rise.x + 0.1, y: v.y * (spacing * i) + rise.y, z: v.z * (spacing * i) + rise.z };
      piece(info.scaffold as string, angle, rise, build, center, scaffoldHeight);
      created++;
      // support layers under it down to the ground
      let offset = rise.z;
      const sr = { ...rise };
      const sb = { ...build };
      const sc = { ...center };
      while (offset >= 0) {
        sr.z -= supportHeight;
        sb.z -= supportHeight;
        sc.z -= supportHeight;
        piece(info.scaffoldSupport as string, angle, sr, sb, sc, supportHeight);
        offset -= supportHeight;
      }
    };
    for (let i = 0; i < iterations; i++) {
      column('left', i);
      if (created < numObjects) column('right', i);
    }
    b.scaffoldPresent = true;
    // while a scaffold is up the bridge cannot be used
    pathfinderOf(this.world)?.changeBridgeState(b.layer, false);
  }

  removeScaffolding(): void {
    const b = this.bridge;
    if (b === undefined || !b.scaffoldPresent) return;
    for (const id of this.scaffold) {
      const o = this.world.get(id);
      const s = o === undefined ? undefined : scaffoldPieces.get(o);
      s?.reverse();
    }
    this.scaffold = [];
    b.scaffoldPresent = false;
    if (this.object.slots.body?.damageState() !== 'rubble') pathfinderOf(this.world)?.changeBridgeState(b.layer, true);
  }

  writeHash(h: HashWriter): void {
    for (const t of this.towers) h.u32(t);
    h.u32(this.scaffold.length);
    for (const s of this.scaffold) h.u32(s);
    const b = this.bridge;
    h.u8(b === undefined ? 0 : (b.scaffoldPresent ? 1 : 0) | (b.closed ? 2 : 0));
  }
}

const norm3 = (v: Vec3): Vec3 => {
  const l = len3(v);
  return l === 0 ? { x: 0, y: 0, z: 0 } : { x: v.x / l, y: v.y / l, z: v.z / l };
};
const len3 = (v: Vec3): number => Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);

// ── the tower module ──────────────────────────────────────────────────────────────────────────

class BridgeTowerBehavior implements Component {
  readonly type = 'bridgeTower';

  constructor(readonly key: string, private readonly obj: SimObject, private readonly world: World) {}

  private bridgeAndTowers(): { bridge: SimObject; ctl: BridgeController } | undefined {
    const link = towerLinkOf(this.obj);
    const bridge = link === undefined ? undefined : this.world.get(link.bridge);
    const ctl = bridgeControllerOf(bridge);
    return bridge === undefined || ctl === undefined ? undefined : { bridge, ctl };
  }

  onDamage(_ctx: Ctx, info: DamageInfo): void {
    const link = this.bridgeAndTowers();
    if (link === undefined) return;
    const source = info.source === null ? undefined : this.world.get(info.source);
    if (isBridgeKind(source)) return;
    const own = this.obj.slots.body;
    if (own === undefined) return;
    const pct = info.amount / own.maxHealth;
    for (const id of link.ctl.towers) {
      const t = this.world.get(id);
      const tb = t?.slots.body;
      if (t === undefined || t === this.obj || tb === undefined) continue;
      tb.attemptDamage(makeDamageInfo({ source: this.obj.id, sourcePlayer: info.sourcePlayer, damageType: info.damageType, deathType: info.deathType, amount: pct * tb.maxHealth }));
    }
    const bb = link.bridge.slots.body;
    if (bb !== undefined) bb.attemptDamage(makeDamageInfo({ source: this.obj.id, sourcePlayer: info.sourcePlayer, damageType: info.damageType, deathType: info.deathType, amount: pct * bb.maxHealth }));
  }

  onHealing(_ctx: Ctx, amount: number, source: ObjectId | null): void {
    const link = this.bridgeAndTowers();
    if (link === undefined) return;
    const src = source === null ? undefined : this.world.get(source);
    if (isBridgeKind(src)) return;
    const own = this.obj.slots.body;
    if (own === undefined) return;
    const pct = amount / own.maxHealth;
    for (const id of link.ctl.towers) {
      const t = this.world.get(id);
      const tb = t?.slots.body;
      if (t === undefined || t === this.obj || tb === undefined) continue;
      tb.heal(pct * tb.maxHealth, this.obj.id);
    }
    const bb = link.bridge.slots.body;
    if (bb !== undefined) bb.heal(pct * bb.maxHealth, this.obj.id);
  }

  /** `BridgeTowerBehavior::onDie`: a tower going down takes the bridge with it. */
  onDie(_ctx: Ctx): void {
    const link = this.bridgeAndTowers();
    link?.bridge.slots.body?.kill(this.obj.id);
  }

  writeHash(h: HashWriter): void {
    const link = towerLinkOf(this.obj);
    h.u32(link?.bridge ?? 0);
  }
}

// ── the scaffold module ───────────────────────────────────────────────────────────────────────

type Motion = 'still' | 'rise' | 'buildAcross' | 'tearDownAcross' | 'sink';

class ScaffoldPiece implements Component {
  readonly type = 'bridgeScaffold';
  private target: Motion = 'still';
  private createPos: Vec3 = { x: 0, y: 0, z: 0 };
  private riseToPos: Vec3 = { x: 0, y: 0, z: 0 };
  private buildPos: Vec3 = { x: 0, y: 0, z: 0 };
  private targetPos: Vec3 = { x: 0, y: 0, z: 0 };
  lateralSpeed = 1;
  verticalSpeed = 1;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly world: World) {
    scaffoldPieces.set(obj, this);
  }

  still(): boolean {
    return this.target === 'still';
  }

  setPositions(create: Vec3, riseTo: Vec3, build: Vec3): void {
    this.createPos = { ...create };
    this.riseToPos = { ...riseTo };
    this.buildPos = { ...build };
  }

  setMotion(m: Motion): void {
    this.target = m;
    this.targetPos = m === 'rise' ? this.riseToPos : m === 'tearDownAcross' ? this.riseToPos : m === 'buildAcross' ? this.buildPos : m === 'sink' ? this.createPos : this.targetPos;
    this.world.wake(this.obj, this);
  }

  /** `BridgeScaffoldBehavior::reverseMotion`. */
  reverse(): void {
    switch (this.target) {
      case 'still': this.setMotion('tearDownAcross'); break;
      case 'rise': this.setMotion('sink'); break;
      case 'buildAcross': this.setMotion('tearDownAcross'); break;
      case 'tearDownAcross': this.setMotion('buildAcross'); break;
      case 'sink': this.setMotion('rise'); break;
    }
  }

  update(_ctx: UpdateContext): Sleep {
    if (this.target === 'still') return SLEEP_FOREVER;
    const pos = this.obj.pos;
    const dir = { x: this.targetPos.x - pos.x, y: this.targetPos.y - pos.y, z: this.targetPos.z - pos.z };
    const v = norm3(dir);
    let top = 1;
    let start = this.createPos;
    let end = this.riseToPos;
    switch (this.target) {
      case 'rise': top = this.verticalSpeed; start = this.createPos; end = this.riseToPos; break;
      case 'sink': top = this.verticalSpeed; start = this.riseToPos; end = this.createPos; break;
      case 'buildAcross': top = this.lateralSpeed; start = this.riseToPos; end = this.buildPos; break;
      case 'tearDownAcross': top = this.lateralSpeed; start = this.buildPos; end = this.riseToPos; break;
      default: break;
    }
    const totalDistance = len3({ x: end.x - start.x, y: end.y - start.y, z: end.z - start.z }) * 0.25;
    const ourDistance = len3({ x: end.x - pos.x, y: end.y - pos.y, z: end.z - pos.z });
    let speed = totalDistance === 0 ? top : (ourDistance / totalDistance) * top;
    const minSpeed = top * 0.08;
    if (speed < minSpeed) speed = minSpeed;
    if (speed > top) speed = top;
    if (speed < 0.001) speed = 0.001;
    const next = { x: v.x * speed + pos.x, y: v.y * speed + pos.y, z: v.z * speed + pos.z };
    const tooFar = (this.targetPos.x - next.x) * dir.x + (this.targetPos.y - next.y) * dir.y + (this.targetPos.z - next.z) * dir.z;
    if (tooFar <= 0) {
      next.x = this.targetPos.x;
      next.y = this.targetPos.y;
      next.z = this.targetPos.z;
      switch (this.target) {
        case 'rise': this.setMotion('buildAcross'); break;
        case 'buildAcross': this.setMotion('still'); break;
        case 'tearDownAcross': this.setMotion('sink'); break;
        case 'sink': this.world.destroy(this.obj.id); break;
        default: break;
      }
    }
    pos.x = next.x;
    pos.y = next.y;
    pos.z = next.z;
    return (this.target as Motion) === 'still' ? SLEEP_FOREVER : 1;
  }

  writeHash(h: HashWriter): void {
    h.str(this.target);
    h.f64(this.obj.pos.x);
    h.f64(this.obj.pos.y);
    h.f64(this.obj.pos.z);
  }
}

// persist: shell - filled by the constructor, so a load's rebuilt object registers its own piece
const scaffoldPieces = new WeakMap<SimObject, ScaffoldPiece>();

// ── the factories ─────────────────────────────────────────────────────────────────────────────

export const bridgeFactory: ComponentFactory = {
  type: 'bridge',
  phase: 'normal',
  status: 'partial',
  disabledTypesToProcess: 'all',
  create(obj: SimObject, config: unknown, ctx: CreateContext): Component {
    return new BridgeBehavior(moduleKey(obj, ctx, 'bridge'), obj, ctx.world, (config ?? {}) as BridgeRuntimeConfig);
  },
};

export const bridgeTowerFactory: ComponentFactory = {
  type: 'bridgeTower',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all',
  create(obj: SimObject, _config: unknown, ctx: CreateContext): Component {
    return new BridgeTowerBehavior(moduleKey(obj, ctx, 'bridgeTower'), obj, ctx.world);
  },
};

export const bridgeScaffoldFactory: ComponentFactory = {
  type: 'bridgeScaffold',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all',
  create(obj: SimObject, _config: unknown, ctx: CreateContext): Component {
    return new ScaffoldPiece(moduleKey(obj, ctx, 'bridgeScaffold'), obj, ctx.world);
  },
};

export const bridgeFactories: readonly ComponentFactory[] = [bridgeFactory, bridgeTowerFactory, bridgeScaffoldFactory];

export { LAYER_Z_CLOSE_ENOUGH };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BridgeBehavior, BridgeTowerBehavior, ScaffoldPiece);
