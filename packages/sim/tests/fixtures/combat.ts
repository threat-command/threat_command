// Owner: WP-C. Fixtures for combat tests: synthetic weapons, armours, Crusader-like and Overlord-like templates, a
// brute-force partition (until WP-A's lands) and a driver that attacks every tick. Synthetic only: every number is
// typed in by hand from the plan's section 3.8 figures; nothing here comes from Zero Hour data.

import type { SimComponentSpec } from '@threat-command/packs/sim';
import type {
  ArmorDef, Component, ComponentFactory, WeaponDef, DistanceType, Geometry, ObjectId, Partition, PlayerSetup, SimContent, SimObject, TemplateDef, Vec3, World,
} from '../../src';
import { DEFAULT_GAME_DATA, EMPTY_ECONOMY_CONTENT, TEMPLATE_ECONOMY_DEFAULTS, createWorld, flat, units } from '../../src';

const { convertUnits } = units;
import { attackStep, combatDataFromDefs, createCombat, withCombatComponents } from '../../src/combat';
import type { CombatData, CombatSystem, ObjectCombatRule } from '../../src/combat';
import type { TurretsConfig } from '../../src/combat';
import { globalBonusesOf } from '../../src/combat';
import { circleToPoint2d, pointToSphere3d } from '../../src/combat/geom';
import { hasStatus } from '../../src/core/status';
import { persistClasses } from '../../src/persist/registry';

// ---- geometry ----

/** Box 15 x 10: bounding circle sqrt(225 + 100) = 18.03 (the plan's "Crusader 18.0"). */
export const CRUSADER_GEOMETRY: Geometry = { shape: 'box', majorRadius: 15, minorRadius: 10, height: 10 };
/** Box 22 x 19: bounding circle sqrt(484 + 361) = 29.07 (the plan's "Overlord 29.1"). */
export const OVERLORD_GEOMETRY: Geometry = { shape: 'box', majorRadius: 22, minorRadius: 19, height: 14 };
export const SPHERE_1: Geometry = { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 };

// ---- weapons (sim units: ticks, per tick) ----

export function weaponDef(p: Partial<WeaponDef> & { id: string }): WeaponDef {
  return {
    primaryDamage: 0, primaryRadius: 0, secondaryDamage: 0, secondaryRadius: 0, damageType: 'armorPiercing', deathType: 'normal',
    range: 100, minRange: 0, projectile: null, projectileSpeed: 999999 / 30, delayMinTicks: 0, delayMaxTicks: 0, clipSize: 0, clipReloadTicks: 0,
    autoReload: 'yes', preAttackDelayTicks: 0, preAttackType: 'perShot', radiusDamageAffects: ['allies', 'enemies', 'neutrals'], targets: ['ground'],
    bonuses: [], native: {},
    ...p,
  };
}

/** 60 damage in radius 5, range 150, one shot per 60 ticks, shell at 400/s (plan 3.8). */
export const CRUSADER_GUN = weaponDef({
  id: 'fx.CrusaderGun', primaryDamage: 60, primaryRadius: 5, range: 150, projectile: 'fx.Shell', projectileSpeed: 400 / 30, delayMinTicks: 60, delayMaxTicks: 60,
});
/** 80 in radius 5, 20 out to radius 10, range 175, clip 2, 9 ticks between shots, 60 ticks to reload, shell at 300/s. */
export const OVERLORD_GUN = weaponDef({
  id: 'fx.OverlordGun', primaryDamage: 80, primaryRadius: 5, secondaryDamage: 20, secondaryRadius: 10, range: 175, projectile: 'fx.Shell',
  projectileSpeed: 300 / 30, delayMinTicks: 9, delayMaxTicks: 9, clipSize: 2, clipReloadTicks: 60,
});
/** The Crusader gun without a shell: damage lands after distance / 400-per-second ticks. */
export const INSTANT_GUN = weaponDef({
  id: 'fx.InstantGun', primaryDamage: 60, primaryRadius: 0, range: 150, projectileSpeed: 400 / 30, delayMinTicks: 60, delayMaxTicks: 60,
});

export const TANK_ARMOR: ArmorDef = { id: 'fx.TankArmor', multiplier: { armorPiercing: 1, smallArms: 0.25, explosion: 0.5 } };
export const HEAVY_ARMOR: ArmorDef = { id: 'fx.HeavyArmor', multiplier: { armorPiercing: 0.5, unresistable: 0.1, subdualUnresistable: 0.1 } };
export const VET_ARMOR: ArmorDef = { id: 'fx.VetArmor', multiplier: { armorPiercing: 0.8 } };

export function combatData(weapons: readonly WeaponDef[] = [], armors: readonly ArmorDef[] = []): CombatData {
  return combatDataFromDefs(
    [CRUSADER_GUN, OVERLORD_GUN, INSTANT_GUN, ...weapons],
    [TANK_ARMOR, HEAVY_ARMOR, VET_ARMOR, ...armors],
    globalBonusesOf({ gameData: DEFAULT_GAME_DATA } as SimContent),
  );
}

// ---- templates ----

export function spec(type: string, config: unknown = {}, key = type): SimComponentSpec {
  // Configs are authored in ruleset units (ms, deg, percent) and converted exactly as `compileContent` converts them.
  return { type, key, config: convertUnits(config) as SimComponentSpec['config'] };
}

export const SHELL: Omit<TemplateDef, 'index'> = {
  id: 'fx.Shell', kinds: ['projectile'], geometry: SPHERE_1, layer: 'air',
  components: [
    spec('body.active', { maxHealth: 100, initialHealth: 100 }),
    spec('dumbProjectile', { firstHeight: 10, secondHeight: 10, firstPercentIndent: 50, secondPercentIndent: 90, flightPathAdjustDistPerTick: 100 / 30 }),
  ],
};

export interface UnitOptions {
  id: string;
  hp: number;
  geometry?: Geometry;
  kinds?: readonly string[];
  armor?: string | null;
  weapon?: string | null;
  /** Extra weapon sets (veteran, elite ...). */
  extraSets?: ObjectCombatRule['weaponSets'];
  experience?: ObjectCombatRule['experience'];
  armorSets?: ObjectCombatRule['armorSets'];
  /** A `TurretsConfig` authored in ruleset units (deg per second, ms); converted like the compiler converts it. */
  turrets?: Record<string, unknown>;
  extra?: readonly SimComponentSpec[];
  /** Adds the test driver last so it runs after the combat components of the same object. */
  driver?: boolean;
}

const NO_XP: ObjectCombatRule['experience'] = { value: [0, 0, 0, 0], required: [0, 0, 0, 0], trainable: false };

export function unit(o: UnitOptions): Omit<TemplateDef, 'index'> {
  const rule: ObjectCombatRule = {
    armorSets: o.armorSets ?? [{ conditions: [], armor: o.armor === undefined ? 'fx.TankArmor' : o.armor }],
    weaponSets: [
      ...(o.weapon === null || o.weapon === undefined ? [] : [{ conditions: [], weapons: [{ slot: 'primary' as const, ref: o.weapon }], shareReloadTime: false }]),
      ...(o.extraSets ?? []),
    ],
    experience: o.experience ?? NO_XP,
  };
  const base: SimComponentSpec[] = [spec('body.active', { maxHealth: o.hp, initialHealth: o.hp }), ...(o.extra ?? [])];
  const components = withCombatComponents(rule, base, o.turrets === undefined ? undefined : (convertUnits(o.turrets) as unknown as TurretsConfig));
  if (o.driver !== false) components.push(spec('test.attacker'));
  return { id: o.id, kinds: o.kinds ?? ['vehicle'], geometry: o.geometry ?? CRUSADER_GEOMETRY, layer: 'ground', components };
}

/** A target that never fights back: huge health, no weapon, no driver. */
export const dummy = (id = 'fx.Dummy', hp = 1e9, geometry: Geometry = CRUSADER_GEOMETRY): Omit<TemplateDef, 'index'> =>
  unit({ id, hp, geometry, weapon: null, driver: false });

/** A unit that fires `weapon` and nothing else, for schedule and range tests. */
export const shooter = (weapon: string, id = 'fx.Shooter', geometry: Geometry = CRUSADER_GEOMETRY): Omit<TemplateDef, 'index'> =>
  unit({ id, hp: 1e9, geometry, weapon });

/** 480 hp tank with the Crusader gun and the veterancy table of the plan's Crusader (values 100/100/200/400, required 0/200/300/600). */
export const CRUSADER_XP: ObjectCombatRule['experience'] = { value: [100, 100, 200, 400], required: [0, 200, 300, 600], trainable: true };

export const crusader = (): Omit<TemplateDef, 'index'> =>
  unit({ id: 'fx.Crusader', hp: 480, geometry: CRUSADER_GEOMETRY, weapon: 'fx.CrusaderGun', experience: CRUSADER_XP });
export const overlord = (): Omit<TemplateDef, 'index'> =>
  unit({ id: 'fx.Overlord', hp: 1100, geometry: OVERLORD_GEOMETRY, weapon: 'fx.OverlordGun', experience: CRUSADER_XP });

// ---- partition (brute force) ----

export class BruteForcePartition implements Partition {
  private world: World | null = null;
  bind(w: World): void { this.world = w; }
  insert(): void {}
  remove(): void {}
  update(): void {}
  tracks(): boolean { return true; }
  step(): void {}
  visibleTo(): boolean { return true; }

  private d(type: DistanceType, pos: Vec3, o: SimObject): number {
    if (type === 'boundingSphere3d') return pointToSphere3d(pos, o);
    if (type === 'boundingCircle2d') return circleToPoint2d(o, pos);
    const dx = o.pos.x - pos.x;
    const dy = o.pos.y - pos.y;
    const dz = type === 'center3d' ? o.pos.z - pos.z : 0;
    return Math.sqrt(dx * dx + dy * dy + dz * dz);
  }

  inRange(pos: Vec3, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): SimObject[] {
    const w = this.world as World;
    const rows: Array<{ o: SimObject; d: number }> = [];
    for (const o of w.objects()) {
      if (hasStatus(o.status, 'destroyed')) continue;
      if (filter !== undefined && !filter(o)) continue;
      const d = this.d(type, pos, o);
      if (d <= radius) rows.push({ o, d });
    }
    rows.sort((a, b) => a.d * a.d - b.d * b.d || a.o.id - b.o.id);
    return rows.map((r) => r.o);
  }

  closest(pos: Vec3, radius: number, type: DistanceType, filter?: (o: SimObject) => boolean): SimObject | null {
    return this.inRange(pos, radius, type, filter)[0] ?? null;
  }

  distance(a: SimObject, b: SimObject): number {
    return Math.sqrt((a.pos.x - b.pos.x) ** 2 + (a.pos.y - b.pos.y) ** 2);
  }
}

// ---- driver: attacks its assigned target every tick (WP-A's AI does this in the real game) ----

export interface Driver {
  factory: ComponentFactory;
  /** attacker id -> target id. */
  targets: Map<ObjectId, ObjectId>;
  /** (tick, attacker, result) for every attack step. */
  log: Array<{ tick: number; id: ObjectId; result: string }>;
  fired: Array<{ tick: number; id: ObjectId }>;
}

export function attackDriver(): Driver {
  const targets = new Map<ObjectId, ObjectId>();
  const log: Driver['log'] = [];
  const fired: Driver['fired'] = [];
  const factory: ComponentFactory = {
    type: 'test.attacker',
    phase: 'normal',
    status: 'ported',
    create(obj): Component {
      return {
        type: 'test.attacker',
        key: 'attacker',
        update: (ctx) => {
          const tid = targets.get(obj.id);
          const victim = tid === undefined ? undefined : ctx.world.get(tid);
          if (victim === undefined || hasStatus(victim.status, 'destroyed') || hasStatus(victim.status, 'dying')) return 1;
          const r = attackStep(obj, { kind: 'object', id: victim.id }, victim.pos);
          log.push({ tick: ctx.tick, id: obj.id, result: r.result });
          if (r.result === 'fired') fired.push({ tick: ctx.tick, id: obj.id });
          return 1;
        },
        writeHash: () => {},
      };
    },
  };
  return { factory, targets, log, fired };
}

// ---- world ----

export const TWO_PLAYERS: readonly PlayerSetup[] = [
  { index: 1, faction: 'fx.A', color: 1, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.B', color: 2 },
];

export interface CombatWorld {
  world: World;
  combat: CombatSystem;
  driver: Driver;
  partition: BruteForcePartition;
  /** Creates a unit and returns it. */
  spawn(template: string, owner: number, x: number, y: number, yaw?: number): SimObject;
  /** Steps until `pred` or `max` ticks; returns the tick it stopped on. */
  run(max: number, pred?: () => boolean): number;
}

export interface CombatWorldOptions {
  templates: ReadonlyArray<Omit<TemplateDef, 'index'>>;
  data?: CombatData;
  seed?: number;
  players?: readonly PlayerSetup[];
  extraFactories?: readonly ComponentFactory[];
  /** Compiled locomotors by id (speed per tick), for content that resolves a template's locomotor set (a missile's top speed). */
  locomotors?: ReadonlyMap<string, { id: string; speed: number }>;
  /** Use the world's own spatial partition (and so its collide pass) instead of the brute-force one, which never dispatches a collision. */
  realPartition?: boolean;
}

export function makeCombatWorld(o: CombatWorldOptions): CombatWorld {
  const defs: TemplateDef[] = [SHELL, ...o.templates].map((t, index) => ({ ...TEMPLATE_ECONOMY_DEFAULTS, ...t, index }));
  // persist: immutable - the test content's lookup
  const byId = new Map(defs.map((t) => [t.id, t] as const));
  const content: SimContent = { contentHash: '00000000', templates: defs, gameData: DEFAULT_GAME_DATA, template: (id) => byId.get(id), ...EMPTY_ECONOMY_CONTENT, ...(o.locomotors === undefined ? {} : { locomotors: o.locomotors as unknown as SimContent['locomotors'] }) };
  const combat = createCombat(o.data ?? combatData());
  const driver = attackDriver();
  const partition = new BruteForcePartition();
  const world = createWorld({
    seed: o.seed ?? 1,
    content,
    map: flat(100, 100),
    players: o.players ?? TWO_PLAYERS,
    factories: [...combat.factories, driver.factory, ...(o.extraFactories ?? [])],
    services: { combat: combat.service, ...(o.realPartition === true ? {} : { partition }), terrain: { heightAt: () => 0, normalAt: () => ({ x: 0, y: 0, z: 1 }), isUnderWater: () => false } },
    debugCommands: true,
  });
  partition.bind(world);
  combat.service.bind(world);
  // Milestone 6: these tests are about combat, not fog; every player sees the whole map (the vision tests have their own worlds)
  for (const p of world.players) if (p.index > 0) world.vision.revealAll(p.index, true);
  return {
    world, combat, driver, partition,
    spawn: (template, owner, x, y, yaw = 0) => world.create(template, owner, { x, y, z: 0 }, yaw),
    run(max, pred) {
      for (let i = 0; i < max; i++) {
        world.step();
        if (pred?.() === true) break;
      }
      return world.tick;
    },
  };
}

// Save/load stage 2: the classes a checkpoint may hold (persist/registry.ts).
persistClasses(BruteForcePartition);
