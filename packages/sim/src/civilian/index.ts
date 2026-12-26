// The civilian buildings and cars of the stock maps (docs/components/civilian.md): `structureCollapse`, `structureTopple`, `death.keep`, `death.crushed`, `float`, `fireWeapon.whenDamaged`.
// Without them map objects die wrongly or never: a civilian building with no die module stays on the map as the ruin it is, and the collapse and topple updates are what play its fall.
// All six are ports of the EA modules of the same names (StructureCollapseUpdate.cpp, StructureToppleUpdate.cpp, KeepObjectDie.cpp, CrushDie.cpp, FloatUpdate.cpp,
// FireWeaponWhenDamagedBehavior.cpp). Deviations: FX lists, shudder and the drawable's instance matrix are presentation and are not ported (the random draws they would make in EA are
// the GameClient stream's, not the logic stream's, for shudder and bursts; the FX-list picks that EA takes from the logic stream are not drawn here); GLA is out of scope.

import { SLEEP_FOREVER } from '../contracts';
import type { Component, ComponentFactory, Ctx, DamageInfo, DeathInfo, HashWriter, ObjectId, SimObject, Sleep, UpdateContext, Vec3, World } from '../contracts';
import { computeBonus } from '../combat/bonuses';
import { isDieApplicable } from '../combat/death/common';
import type { DieMuxConfig } from '../combat/death/common';
import { dealWeaponDamage } from '../combat/radiusDamage';
import type { CombatService } from '../combat/runtime';
import { bodyOf, moduleKey, weaponsOf } from '../combat/slots';
import { Weapon } from '../combat/weapon';
import { hasBit, hasStatus, setCondition } from '../core/status';
import { PI, atan2, cos, sin } from '../math/dmath';
import { conditionBit } from '@threat-command/packs/sim';
import { upgradeFactory } from '../upgrades/mux';
import type { MuxConfig } from '../upgrades/mux';
import { persistClasses, withState } from '../persist/registry';

type Phase = 'initial' | 'delay' | 'burst' | 'final';

/** Runs a random one of the OCLs listed for a phase (EA `doPhaseStuff` with a count of one), at `where`. */
function runPhase(world: World, self: SimObject, ocls: readonly { phase: Phase; ocl: string }[], phase: Phase, where: Vec3): void {
  const list = ocls.filter((o) => o.phase === phase);
  if (list.length === 0) return;
  const pick = list[world.rng.int(0, list.length - 1)] as { ocl: string };
  world.services.ocl.run(pick.ocl, { source: self, pos: { x: where.x, y: where.y, z: where.z }, yaw: self.yaw, owner: self.owner });
}

const here = (o: SimObject): Vec3 => ({ x: o.pos.x, y: o.pos.y, z: o.pos.z });

// ---- structureCollapse --------------------------------------------------------------------------------------------------

export interface StructureCollapseRuntimeConfig {
  minCollapseDelayTicks: number;
  maxCollapseDelayTicks: number;
  collapseDamping: number;
  maxShudder: number;
  minBurstDelayTicks: number;
  maxBurstDelayTicks: number;
  bigBurstFrequency: number;
  ocls: readonly { phase: Phase; ocl: string }[];
}

type CollapseState = 'standing' | 'waiting' | 'collapsing' | 'done';
const COLLAPSE_STATES: readonly CollapseState[] = ['standing', 'waiting', 'collapsing', 'done'];

/**
 * StructureCollapseUpdate: when the building dies it waits a random `MinCollapseDelay..MaxCollapseDelay`, then sinks. Each update of the sink lowers the building by the velocity and then raises the
 * velocity by `gravity * (1 - CollapseDamping)`; when it has sunk by its own height the final OCL runs and the module sleeps for good. Bursts (the `BURST` OCL one time in
 * `BigBurstFrequency`, the `DELAY` OCL otherwise) go off every `MinBurstDelay..MaxBurstDelay`.
 */
class StructureCollapse implements Component {
  readonly type = 'structureCollapse';
  private state: CollapseState = 'standing';
  private collapseTick = 0;
  private burstTick = 0;
  private velocity = 0;
  private height = 0;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: StructureCollapseRuntimeConfig) {}

  onDie(ctx: Ctx, _info: DeathInfo): void {
    if (this.state !== 'standing') return;
    const world = ctx.world;
    this.collapseTick = ctx.tick + world.rng.int(this.cfg.minCollapseDelayTicks, this.cfg.maxCollapseDelayTicks);
    runPhase(world, this.obj, this.cfg.ocls, 'initial', here(this.obj));
    this.state = 'waiting';
    this.height = 0;
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    const world = ctx.world;
    const me = this.obj;
    const now = ctx.tick;
    const cfg = this.cfg;
    if (this.state === 'standing' || this.state === 'done') return SLEEP_FOREVER;
    if (this.state === 'waiting' && now >= this.collapseTick) {
      this.state = 'collapsing';
      runPhase(world, me, cfg.ocls, 'burst', here(me));
      this.burstTick = now + world.rng.int(cfg.minBurstDelayTicks, cfg.maxBurstDelayTicks);
    }
    if (this.state === 'collapsing') {
      this.height -= this.velocity;
      this.velocity -= world.gameData.gravity * (1 - cfg.collapseDamping);
      if (now >= this.burstTick) {
        runPhase(world, me, cfg.ocls, world.rng.int(1, Math.max(1, cfg.bigBurstFrequency)) === 1 ? 'burst' : 'delay', here(me));
        this.burstTick += world.rng.int(cfg.minBurstDelayTicks, cfg.maxBurstDelayTicks);
      }
      if (this.height + me.template.geometry.height <= 0) {
        this.state = 'done';
        runPhase(world, me, cfg.ocls, 'final', here(me));
        setCondition(me.conditions, 'rubble', false);
        setCondition(me.conditions, 'postCollapse', true);
        return SLEEP_FOREVER;
      }
    }
    return 1;
  }

  /** The module's state for tests and the debug overlay. */
  progress(): { state: CollapseState; height: number } {
    return { state: this.state, height: this.height };
  }

  writeHash(h: HashWriter): void {
    h.u8(COLLAPSE_STATES.indexOf(this.state));
    h.f64(this.collapseTick);
    h.f64(this.burstTick);
    h.f64(this.velocity);
    h.f64(this.height);
  }
}

// ---- structureTopple ----------------------------------------------------------------------------------------------------

export interface StructureToppleRuntimeConfig {
  minToppleDelayTicks: number;
  maxToppleDelayTicks: number;
  minToppleBurstDelayTicks: number;
  maxToppleBurstDelayTicks: number;
  structuralIntegrity: number;
  structuralDecay: number;
  crushingWeapon: string | null;
}

type ToppleState = 'standing' | 'waitingForStart' | 'toppling' | 'waitingForDone' | 'done';
const TOPPLE_STATES: readonly ToppleState[] = ['standing', 'waitingForStart', 'toppling', 'waitingForDone', 'done'];
const TOPPLE_ACCELERATION_FACTOR = 0.02;
/** The crushing weapon does nothing until the building is within this angle of the ground (StructureToppleUpdate.cpp:362). */
const THETA_CEILING = PI / 6;
const WEAPON_SPACING = 25;

/**
 * StructureToppleUpdate: a dead tower waits `MinToppleDelay..MaxToppleDelay`, then falls away from its killer (the opposite of the direction fired from, plus up to PI / 8 either way;
 * a random direction when there is no attacker). The angle grows by a velocity that gains `0.02 * sin(angle) * (1 - integrity)` each update while the integrity decays by
 * `StructuralDecay`; once it is within PI / 6 of the ground the crushing weapon is fired along the length and width of the falling building. At PI / 2 the final OCL runs.
 */
class StructureTopple implements Component {
  readonly type = 'structureTopple';
  private state: ToppleState = 'standing';
  private toppleTick = 0;
  private dirX = 0;
  private dirY = 0;
  private velocity = 0;
  private angle = 0.001; // "need to give it a little nudge in the right direction"
  private integrity = 0;
  private lastCrushed = 0;
  private readonly buildingHeight: number;

  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: StructureToppleRuntimeConfig) {
    this.buildingHeight = obj.template.geometry.height; // taken before it dies, when the rubble state's extent is tiny
  }

  onDie(ctx: Ctx, info: DeathInfo): void {
    if (this.state !== 'standing') return;
    const world = ctx.world;
    const cfg = this.cfg;
    this.toppleTick = ctx.tick + world.rng.int(cfg.minToppleDelayTicks, cfg.maxToppleDelayTicks);
    const attacker = info.damage.source === null ? undefined : world.get(info.damage.source);
    let direction: number;
    if (attacker === undefined) direction = world.rng.real(0, 2 * PI);
    else direction = atan2(this.obj.pos.y - attacker.pos.y, this.obj.pos.x - attacker.pos.x) + world.rng.real(-PI / 8, PI / 8);
    this.dirX = cos(direction);
    this.dirY = sin(direction);
    this.state = 'waitingForStart';
    world.wake(this.obj, this);
  }

  update(ctx: UpdateContext): Sleep {
    const now = ctx.tick;
    const cfg = this.cfg;
    if (this.state === 'standing' || this.state === 'done') return SLEEP_FOREVER;
    if (this.state === 'waitingForStart' && now >= this.toppleTick) {
      this.state = 'toppling';
      this.integrity = cfg.structuralIntegrity;
    }
    if (this.state === 'toppling') {
      this.velocity += TOPPLE_ACCELERATION_FACTOR * (sin(this.angle) * (1 - this.integrity));
      if (this.integrity > 0) {
        this.integrity *= cfg.structuralDecay;
        if (this.integrity < 0) this.integrity = 0;
      }
      this.angle += this.velocity;
      this.crush(ctx.world, PI / 2 - this.angle);
      if (this.angle >= PI / 2) {
        this.velocity -= this.angle - PI / 2;
        this.angle = PI / 2;
        this.state = 'waitingForDone';
        this.crush(ctx.world, 0);
        this.toppleTick = now;
      }
    }
    if (this.state === 'waitingForDone' && this.toppleTick <= now) {
      setCondition(this.obj.conditions, 'rubble', false);
      setCondition(this.obj.conditions, 'postCollapse', true);
      this.state = 'done';
      return SLEEP_FOREVER;
    }
    return 1;
  }

  /** `applyCrushingDamage(theta)`: theta is the building's angle to the ground. */
  private crush(world: World, theta: number): void {
    if (theta > THETA_CEILING || this.cfg.crushingWeapon === null) return;
    const rt = (world.services.combat as CombatService).runtime;
    const def = rt.data.weapon(this.cfg.crushingWeapon);
    if (def === undefined) return;
    const me = this.obj;
    const g = me.template.geometry;
    const toppleAngle = atan2(this.dirY, this.dirX);
    const angle = me.yaw - toppleAngle;
    const minor = g.minorRadius * cos(angle);
    const major = g.majorRadius * sin(angle);
    const facingWidth = Math.sqrt(major * major + minor * minor) / 2;
    const maxDistance = this.buildingHeight * (1 - sin(theta));
    let j = this.lastCrushed;
    for (; j < maxDistance; j += WEAPON_SPACING) this.line(world, def, rt.data.globalBonuses, j * cos(toppleAngle), j * sin(toppleAngle), facingWidth, toppleAngle);
    this.line(world, def, rt.data.globalBonuses, maxDistance * cos(toppleAngle), maxDistance * sin(toppleAngle), facingWidth, toppleAngle);
    this.lastCrushed = j;
  }

  /** `doDamageLine`: the weapon goes off every 25 units across the face, and once on the edge. */
  private line(world: World, def: import('../contracts').WeaponDef, globalBonuses: Parameters<typeof computeBonus>[0], jcos: number, jsin: number, facingWidth: number, toppleAngle: number): void {
    const me = this.obj;
    const fire = (x: number, y: number): void => {
      dealWeaponDamage(world, {
        weapon: def, bonus: computeBonus(globalBonuses, def, new Set()), sourceId: me.id, sourcePlayer: me.owner, victimId: null, pos: { x, y, z: me.pos.z }, selfIds: [me.id],
      });
    };
    for (let i = -facingWidth; i < facingWidth; i += WEAPON_SPACING) fire(me.pos.x + jcos + i * sin(toppleAngle), me.pos.y + jsin + i * cos(toppleAngle));
    fire(me.pos.x + jcos + facingWidth * sin(toppleAngle), me.pos.y + jsin + facingWidth * cos(toppleAngle));
  }

  progress(): { state: ToppleState; angle: number; direction: number } {
    return { state: this.state, angle: this.angle, direction: atan2(this.dirY, this.dirX) };
  }

  writeHash(h: HashWriter): void {
    h.u8(TOPPLE_STATES.indexOf(this.state));
    h.f64(this.toppleTick);
    h.f64(this.dirX);
    h.f64(this.dirY);
    h.f64(this.velocity);
    h.f64(this.angle);
    h.f64(this.integrity);
    h.f64(this.lastCrushed);
  }
}

// ---- death.keep, death.crushed ------------------------------------------------------------------------------------------

/** `KeepObjectDie`: a die module that does nothing: the object is left where it fell (a tech building or a monument stays as its ruin). It exists so the object has a die module at all. */
class DeathKeep implements Component {
  readonly type = 'death.keep';
  constructor(readonly key: string) {}
  writeHash(_h: HashWriter): void {}
}

/** `CrushDie`'s crush point (CrushDie.cpp:48): which end of the victim the crusher is nearest, given which ends are already flat. */
function crushPoint(crusher: SimObject, victim: SimObject, frontCrushed: boolean, backCrushed: boolean): 'none' | 'total' | 'front' | 'back' {
  const offset = victim.geometry.majorRadius * 0.5;
  const ux = cos(victim.yaw) * offset;
  const uy = sin(victim.yaw) * offset;
  const d = (x: number, y: number): number => ((x - crusher.pos.x) * (x - crusher.pos.x)) + ((y - crusher.pos.y) * (y - crusher.pos.y));
  let result: 'none' | 'total' | 'front' | 'back' = 'none';
  let best = 99999;
  if (!frontCrushed && !backCrushed) {
    result = 'total';
    best = d(victim.pos.x, victim.pos.y);
  }
  if (!frontCrushed) {
    const dist = d(victim.pos.x + ux, victim.pos.y + uy);
    if (dist < best) {
      result = backCrushed ? 'total' : 'front';
      best = dist;
    }
  }
  if (!backCrushed) {
    const dist = d(victim.pos.x - ux, victim.pos.y - uy);
    if (dist < best) {
      result = frontCrushed ? 'total' : 'back';
      best = dist;
    }
  }
  return result;
}

/** `CrushDie`: a crushed car goes flat at the end the crusher drove over (or at both). The ends are the `frontCrushed` / `backCrushed` model conditions. */
class DeathCrushed implements Component {
  readonly type = 'death.crushed';
  constructor(readonly key: string, private readonly obj: SimObject, private readonly cfg: DieMuxConfig) {}

  onDie(ctx: Ctx, info: DeathInfo): void {
    if (!isDieApplicable(this.cfg, this.obj, info.damage) || info.damage.damageType !== 'crush') return;
    const crusher = info.damage.source === null ? undefined : ctx.world.get(info.damage.source);
    const front = hasBit(this.obj.conditions, conditionBit('frontCrushed'));
    const back = hasBit(this.obj.conditions, conditionBit('backCrushed'));
    const kind = crusher === undefined ? 'total' : crushPoint(crusher, this.obj, front, back);
    if (kind === 'none') return;
    setCondition(this.obj.conditions, 'frontCrushed', kind === 'total' || kind === 'front');
    setCondition(this.obj.conditions, 'backCrushed', kind === 'total' || kind === 'back');
  }

  writeHash(_h: HashWriter): void {}
}

// ---- float --------------------------------------------------------------------------------------------------------------

/** `FloatUpdate`: an enabled floater is put on the water's surface under it every tick. */
class Float implements Component {
  readonly type = 'float';
  constructor(readonly key: string, private readonly obj: SimObject, private readonly enabled: boolean) {}

  update(ctx: UpdateContext): Sleep {
    if (!this.enabled) return SLEEP_FOREVER;
    const terrain = ctx.world.services.terrain as { waterHeightAt?(x: number, y: number): number | null };
    const z = terrain.waterHeightAt?.(this.obj.pos.x, this.obj.pos.y);
    if (z !== undefined && z !== null) this.obj.pos.z = z;
    return 1;
  }

  writeHash(_h: HashWriter): void {}
}

// ---- fireWeapon.whenDamaged ---------------------------------------------------------------------------------------------

export interface WhenDamagedRuntimeConfig extends MuxConfig {
  startsActive: boolean;
  reactionWeaponPristine: string | null;
  reactionWeaponDamaged: string | null;
  reactionWeaponReallyDamaged: string | null;
  continuousWeaponPristine: string | null;
  continuousWeaponDamaged: string | null;
  continuousWeaponReallyDamaged: string | null;
  damageTypes: readonly string[];
  damageAmount: number;
}

const STATE_SLOT = { pristine: 0, damaged: 1, reallyDamaged: 2, rubble: -1 } as const;

/**
 * FireWeaponWhenDamagedBehavior: a damaged object goes off like a weapon at its own position. Reaction weapons fire when a hit of a listed type that did at least `DamageAmount` (after armour)
 * lands, one weapon per damage state; continuous weapons fire whenever they are ready, again one per damage state. A rubble building fires nothing (the stock data names no rubble weapon).
 * Active from creation with `StartsActive`, else once its upgrade is owned. Each weapon keeps its own reload.
 */
export const whenDamagedFactory: ComponentFactory = upgradeFactory<WhenDamagedRuntimeConfig>('fireWeapon.whenDamaged', (obj, cfg, world) => {
  const rt = (): CombatService['runtime'] => (world.services.combat as CombatService).runtime;
  const make = (id: string | null): Weapon | null => {
    if (id === null || id === undefined) return null;
    const def = rt().data.weapon(id);
    if (def === undefined) return null;
    const w = new Weapon('primary', def);
    w.reload(world.tick, computeBonus(rt().data.globalBonuses, def, new Set()), true);
    return w;
  };
  const reaction = [make(cfg.reactionWeaponPristine), make(cfg.reactionWeaponDamaged), make(cfg.reactionWeaponReallyDamaged)];
  const continuous = [make(cfg.continuousWeaponPristine), make(cfg.continuousWeaponDamaged), make(cfg.continuousWeaponReallyDamaged)];
  const hasContinuous = continuous.some((w) => w !== null);
  const st = {
    active: cfg.startsActive === true,
    shots: 0,
  };

  const fire = (w: Weapon): void => {
    const now = world.tick;
    const conditions = new Set(weaponsOf(obj)?.bonusConditions() ?? []);
    const bonus = computeBonus(rt().data.globalBonuses, w.def, conditions);
    dealWeaponDamage(world, { weapon: w.def, bonus, sourceId: obj.id, sourcePlayer: obj.owner, victimId: null, pos: here(obj), selfIds: [obj.id] });
    w.afterShot(now, bonus, world.rng, 1);
    st.shots++;
  };
  const wake = (): void => {
    const i = obj.components.findIndex((c) => c.type === 'fireWeapon.whenDamaged');
    if (i >= 0) obj.nextCallTick[i] = Math.min(obj.nextCallTick[i] ?? world.tick, world.tick + 1);
  };
  const slotOf = (): number => STATE_SLOT[bodyOf(obj)?.damageState() ?? 'pristine'];

  return withState({
    apply(): void {
      st.active = true;
      if (hasContinuous) wake();
    },
    reset(): void {
      st.active = false;
    },
    hash(h: HashWriter): void {
      h.bool(st.active);
      h.u32(st.shots);
      for (const w of [...reaction, ...continuous]) {
        h.bool(w !== null);
        if (w !== null) {
          h.f64(w.whenCanFireAgain);
          h.i32(w.ammo);
        }
      }
    },
    members: {
      onDamage(ctx: Ctx, info: DamageInfo): void {
        if (!st.active || !cfg.damageTypes.includes(info.damageType)) return;
        const dealt = bodyOf(obj)?.lastDamage.dealt ?? 0; // "use actual [post-armor] damage dealt"
        if (dealt < cfg.damageAmount) return;
        const slot = slotOf();
        const w = slot < 0 ? null : reaction[slot];
        if (w !== null && w !== undefined && w.status(ctx.tick) === 'ready') fire(w);
      },
      update(ctx: UpdateContext): Sleep {
        if (!st.active || !hasContinuous) return SLEEP_FOREVER;
        const slot = slotOf();
        const w = slot < 0 ? null : continuous[slot];
        if (w !== null && w !== undefined && w.status(ctx.tick) === 'ready') fire(w);
        return 1;
      },
    },
  }, st);
});

// ---- the factories ------------------------------------------------------------------------------------------------------

export const structureCollapseFactory: ComponentFactory = {
  type: 'structureCollapse',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all', // a dead building keeps falling
  create: (obj, config, ctx) => new StructureCollapse(moduleKey(obj, ctx, 'structureCollapse'), obj, config as StructureCollapseRuntimeConfig),
};

export const structureToppleFactory: ComponentFactory = {
  type: 'structureTopple',
  phase: 'normal',
  status: 'ported',
  disabledTypesToProcess: 'all',
  create: (obj, config, ctx) => new StructureTopple(moduleKey(obj, ctx, 'structureTopple'), obj, config as StructureToppleRuntimeConfig),
};

export const deathKeepFactory: ComponentFactory = {
  type: 'death.keep',
  phase: 'normal',
  status: 'ported',
  create: (obj, _config, ctx) => new DeathKeep(moduleKey(obj, ctx, 'death.keep')),
};

export const deathCrushedFactory: ComponentFactory = {
  type: 'death.crushed',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => new DeathCrushed(moduleKey(obj, ctx, 'death.crushed'), obj, config as DieMuxConfig),
};

export const floatFactory: ComponentFactory = {
  type: 'float',
  phase: 'normal',
  status: 'ported',
  create: (obj, config, ctx) => new Float(moduleKey(obj, ctx, 'float'), obj, (config as { enabled: boolean }).enabled === true),
};

export const civilianFactories: readonly ComponentFactory[] = [
  structureCollapseFactory, structureToppleFactory, deathKeepFactory, deathCrushedFactory, floatFactory, whenDamagedFactory,
];

/** The collapse and topple modules of an object, for the tests and the debug overlay. */
export function collapseOf(o: SimObject): { progress(): { state: string; height: number } } | undefined {
  return o.components.find((c) => c.type === 'structureCollapse') as unknown as { progress(): { state: string; height: number } } | undefined;
}
export function toppleOf(o: SimObject): { progress(): { state: string; angle: number; direction: number } } | undefined {
  return o.components.find((c) => c.type === 'structureTopple') as unknown as { progress(): { state: string; angle: number; direction: number } } | undefined;
}

export type { ObjectId };

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(StructureCollapse, StructureTopple, DeathKeep, DeathCrushed, Float);
