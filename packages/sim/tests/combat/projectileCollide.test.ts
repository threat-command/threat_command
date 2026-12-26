// Projectile collision with objects in the flight path (EA Weapon.cpp:666 shouldProjectileCollideWith, DumbProjectileBehavior.cpp:467 and MissileAIUpdate.cpp:303
// projectileHandleCollision, PartitionManager.cpp:1959 collidesWith). Spec: docs/components/collide.md R6, projectile-dumb.md P7, missile.md C1.
// Mutations shown to fail it (each applied alone, the named test failed, then restored): enemies / allies / structures / controlledStructures / shrubbery / projectiles / walls /
// smallMissiles / ballisticMissiles flag ignored -> the matching row of "what a shell explodes on"; default mask emptied -> "a weapon that names no mask hits structures";
// intended-victim rule, launcher rule, launcher-container rule, burned rule removed -> the matching case of "the rules before the mask"; exact shape test skipped -> "detonates ON the
// obstacle" and the thin-box and height cases; noCollide ignored -> "an object with the noCollide kind is flown through"; garrison kill skipped / count ignored / forbidden kinds ignored
// -> the two "GarrisonHitKill" cases; missile armed check removed -> "a missile still in its ignition delay is inert"; collide3d z test removed / rotation ignored -> "the shape test".
// Every flight runs through the world's real spatial partition (`realPartition`), because the brute-force fixture partition never dispatches a collision.
import { describe, expect, it } from 'vitest';
import type { Component, ComponentFactory, Geometry, SimObject, TemplateDef } from '../../src';
import { bodyOf, weaponsOf } from '../../src/combat';
import { collideMaskOf, shouldProjectileCollideWith } from '../../src/combat/projectileCollide';
import { setStatus } from '../../src/core/status';
import { geometriesCollide } from '../../src/spatial/collide3d';
import { CRUSADER_GEOMETRY, SHELL, SPHERE_1, combatData, dummy, makeCombatWorld, shooter, spec, weaponDef } from '../fixtures/combat';
import type { CombatWorld } from '../fixtures/combat';

const hp = (o: SimObject): number => bodyOf(o)?.health as number;
const hurt = (o: SimObject): boolean => hp(o) < 1e9;

/** A flat shell (no arc): its centre stays at z 0, inside the z-span of anything standing on the ground. */
const FLAT_SHELL: Omit<TemplateDef, 'index'> = {
  ...SHELL, id: 'fx.FlatShell', components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('dumbProjectile', { firstHeight: 0, secondHeight: 0, firstPercentIndent: 50, secondPercentIndent: 90 })],
};
const gun = (mask: readonly string[] | undefined, extra: object = {}) => weaponDef({
  id: 'fx.CGun', primaryDamage: 60, primaryRadius: 20, range: 600, projectile: 'fx.FlatShell', projectileSpeed: 400 / 30, delayMinTicks: 1000, delayMaxTicks: 1000,
  native: mask === undefined ? {} : { projectileCollidesWith: mask }, ...extra,
});

interface Lane {
  w: CombatWorld;
  shooter: SimObject;
  victim: SimObject;
  obstacle: SimObject;
}

/** shooter (player 1) at x 100, an obstacle at x 250 on the line, the victim (player 2) at x 400; the shell flies along y 100. */
function lane(o: {
  mask?: readonly string[]; weapon?: object; kinds?: readonly string[]; owner: number; geometry?: Geometry; fence?: boolean; z?: number; obstacleY?: number; obstacleYaw?: number;
  extraTemplates?: ReadonlyArray<Omit<TemplateDef, 'index'>>; extraFactories?: readonly ComponentFactory[];
}): Lane {
  const obstacleTpl: Omit<TemplateDef, 'index'> = {
    ...dummy('fx.Obstacle', 1e9, o.geometry ?? CRUSADER_GEOMETRY), kinds: o.kinds ?? ['vehicle'], ...(o.fence === true ? { fence: { width: 10, xOffset: 0 } } : {}),
  };
  const w = makeCombatWorld({
    templates: [shooter('fx.CGun'), dummy(), obstacleTpl, FLAT_SHELL, ...(o.extraTemplates ?? [])],
    data: combatData([gun(o.mask, o.weapon)]), realPartition: true, extraFactories: o.extraFactories ?? [],
  });
  const s = w.spawn('fx.Shooter', 1, 100, 100);
  const v = w.spawn('fx.Dummy', 2, 400, 100);
  const ob = w.spawn('fx.Obstacle', o.owner, 250, o.obstacleY ?? 100, o.obstacleYaw ?? 0);
  if (o.z !== undefined) ob.pos.z = o.z;
  return { w, shooter: s, victim: v, obstacle: ob };
}

/** Fires once at the victim and runs the shell to its end. */
function fireAndRun(l: Lane, ticks = 60): void {
  expect(weaponsOf(l.shooter)?.fire('primary', { kind: 'object', id: l.victim.id })).toBe(true);
  l.w.run(ticks);
}

describe('ProjectileCollidesWith: what a shell explodes on (shouldProjectileCollideWith)', () => {
  // [mask, obstacle kinds, obstacle owner (1 = the firer's, 2 = the enemy, 0 = neutral), hits?, fence]
  const rows: Array<[string, readonly string[] | undefined, readonly string[], number, boolean, boolean?]> = [
    ['enemies hits an enemy unit', ['enemies'], ['vehicle'], 2, true],
    ['enemies spares the firer\'s own unit', ['enemies'], ['vehicle'], 1, false],
    ['enemies spares a neutral unit', ['enemies'], ['vehicle'], 0, false],
    ['allies hits the firer\'s own unit', ['allies'], ['vehicle'], 1, true],
    ['allies spares an enemy unit', ['allies'], ['vehicle'], 2, false],
    ['structures hits an enemy structure', ['structures'], ['structure'], 2, true],
    ['structures hits a neutral structure', ['structures'], ['structure'], 0, true],
    ['structures spares the firer\'s own structure (that is controlledStructures)', ['structures'], ['structure'], 1, false],
    ['structures spares a unit', ['structures'], ['vehicle'], 2, false],
    ['controlledStructures hits the firer\'s own structure', ['controlledStructures'], ['structure'], 1, true],
    ['controlledStructures spares an enemy structure', ['controlledStructures'], ['structure'], 2, false],
    ['shrubbery hits a shrub', ['shrubbery'], ['shrubbery'], 0, true],
    ['structures spares a shrub', ['structures'], ['shrubbery'], 0, false],
    ['walls hits a fence', ['walls'], ['vehicle'], 0, true, true],
    ['structures spares a fence that is not a structure', ['structures'], ['vehicle'], 0, false, true],
    ['projectiles hits another projectile', ['projectiles'], ['projectile'], 2, true],
    ['structures spares another projectile', ['structures'], ['projectile'], 2, false],
    ['smallMissiles hits a small missile', ['smallMissiles'], ['projectile', 'smallMissile'], 2, true],
    ['projectiles alone spares a small missile\'s missile flag but not its projectile kind', ['projectiles'], ['projectile', 'smallMissile'], 2, true],
    ['ballisticMissiles hits a ballistic missile', ['ballisticMissiles'], ['projectile', 'ballisticMissile'], 2, true],
    ['smallMissiles spares a ballistic missile', ['smallMissiles'], ['ballisticMissile'], 2, false],
    ['a weapon that names no mask hits structures (EA default)', undefined, ['structure'], 2, true],
    ['a weapon that names no mask spares an enemy unit', undefined, ['vehicle'], 2, false],
    ['an empty mask hits nothing', [], ['structure'], 2, false],
    ['any one matching flag is enough: enemies + walls vs a fence of the firer', ['enemies', 'walls'], ['vehicle'], 1, true, true],
  ];
  it.each(rows)('%s', (_name, mask, kinds, owner, hits, fence) => {
    const l = lane({ mask, kinds, owner, fence });
    fireAndRun(l);
    expect(hurt(l.obstacle)).toBe(hits);
    // a shell that exploded on the obstacle never reaches the victim, and one that flew past reaches it
    expect(hurt(l.victim)).toBe(!hits);
  });

  it('detonates ON the obstacle: the shell that hits is gone on the tick it touches, well before the end of its flight', () => {
    const l = lane({ mask: ['enemies'], owner: 2 });
    expect(weaponsOf(l.shooter)?.fire('primary', { kind: 'object', id: l.victim.id })).toBe(true);
    const shells = (): SimObject[] => l.w.world.objects().filter((o) => o.template.id === 'fx.FlatShell');
    expect(shells()).toHaveLength(1);
    l.w.run(40, () => hurt(l.obstacle));
    // 400/s = 13.33 per tick; the obstacle's edge (box half-length 15 + the shell's radius 1) is 134 along: tick 10 reaches x 233.3, which is within it
    expect(l.w.world.tick).toBeGreaterThanOrEqual(9);
    expect(l.w.world.tick).toBeLessThanOrEqual(11);
    l.w.run(5);
    expect(shells()).toHaveLength(0);
    expect(hurt(l.victim)).toBe(false);
  });

  it('the exact shape decides, not the bounding circle: a long thin box beside the line has overlapping circles but no contact', () => {
    // the box (half-length 40, half-width 2) at y 120: its bounding circle (radius 40) reaches the line y 100, its body (y 118..122) does not
    const geometry: Geometry = { shape: 'box', majorRadius: 40, minorRadius: 2, height: 10 };
    const miss = lane({ mask: ['enemies'], owner: 2, geometry, obstacleY: 120 });
    fireAndRun(miss);
    expect(hurt(miss.obstacle)).toBe(false);
    expect(hurt(miss.victim)).toBe(true);
    const hit = lane({ mask: ['enemies'], owner: 2, geometry, obstacleY: 101 });
    fireAndRun(hit);
    expect(hurt(hit.obstacle)).toBe(true);
    expect(hurt(hit.victim)).toBe(false);
  });

  it('height matters: a shell at z 0 flies under an obstacle standing at z 50', () => {
    const l = lane({ mask: ['enemies'], owner: 2, z: 50 });
    fireAndRun(l);
    expect(hurt(l.obstacle)).toBe(false);
    expect(hurt(l.victim)).toBe(true);
  });

  it('an object with the noCollide kind is flown through', () => {
    const l = lane({ mask: ['enemies'], owner: 2, kinds: ['vehicle', 'noCollide'] });
    fireAndRun(l);
    expect(hurt(l.obstacle)).toBe(false);
    expect(hurt(l.victim)).toBe(true);
  });

  it('an obstacle beyond the victim is never reached: the victim is hit and the shell ends there', () => {
    const l = lane({ mask: ['enemies'], owner: 2 });
    l.obstacle.pos.x = 520;
    fireAndRun(l);
    expect(hurt(l.victim)).toBe(true);
  });
});

describe('the rules before the mask (shouldProjectileCollideWith called directly)', () => {
  function pair(mask: readonly string[], extra: object = {}) {
    const w = makeCombatWorld({ templates: [shooter('fx.CGun'), dummy(), dummy('fx.Other'), FLAT_SHELL], data: combatData([gun(mask, extra)]) });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const other = w.spawn('fx.Other', 2, 200, 100);
    const shell = w.world.create('fx.FlatShell', 1, { x: 150, y: 100, z: 0 }, 0);
    const def = gun(mask, extra);
    return { w, s, other, shell, def };
  }

  it('the intended victim is always collided with, whatever the mask says', () => {
    const { w, s, other, shell, def } = pair([]);
    expect(shouldProjectileCollideWith(w.world, def, s, shell, other, null)).toBe(false);
    expect(shouldProjectileCollideWith(w.world, def, s, shell, other, other.id)).toBe(true);
  });

  it('never the launcher, even with every flag set and the launcher as the intended victim of nothing', () => {
    const { w, s, shell, def } = pair(['allies', 'enemies', 'structures', 'controlledStructures']);
    expect(shouldProjectileCollideWith(w.world, def, s, shell, s, null)).toBe(false);
  });

  it('never what the launcher is inside (a bunker, a transport)', () => {
    const { w, s, other, shell, def } = pair(['enemies']);
    expect(shouldProjectileCollideWith(w.world, def, s, shell, other, null)).toBe(true);
    s.containedBy = other.id;
    expect(shouldProjectileCollideWith(w.world, def, s, shell, other, null)).toBe(false);
  });

  it('a flame weapon spares what is already burned; another damage type does not', () => {
    const flame = pair(['enemies'], { damageType: 'flame' });
    expect(shouldProjectileCollideWith(flame.w.world, flame.def, flame.s, flame.shell, flame.other, null)).toBe(true);
    setStatus(flame.other.status, 'burned');
    expect(shouldProjectileCollideWith(flame.w.world, flame.def, flame.s, flame.shell, flame.other, null)).toBe(false);
    const beam = pair(['enemies'], { damageType: 'particleBeam' });
    setStatus(beam.other.status, 'burned');
    expect(shouldProjectileCollideWith(beam.w.world, beam.def, beam.s, beam.shell, beam.other, null)).toBe(false);
    const gunfire = pair(['enemies']);
    setStatus(gunfire.other.status, 'burned');
    expect(shouldProjectileCollideWith(gunfire.w.world, gunfire.def, gunfire.s, gunfire.shell, gunfire.other, null)).toBe(true);
  });

  it('the default mask is structures, and a listed mask replaces it', () => {
    expect(collideMaskOf(gun(undefined))).toEqual(['structures']);
    expect(collideMaskOf(gun(['enemies', 'walls']))).toEqual(['enemies', 'walls']);
  });
});

describe('the shape test (PartitionData::collidesWith)', () => {
  const sphere = (r: number): Geometry => ({ shape: 'sphere', majorRadius: r, minorRadius: r, height: r });
  const cyl = (r: number, h: number): Geometry => ({ shape: 'cylinder', majorRadius: r, minorRadius: r, height: h });
  const box = (a: number, b: number, h: number): Geometry => ({ shape: 'box', majorRadius: a, minorRadius: b, height: h });
  const at = (x: number, y: number, z = 0) => ({ x, y, z });

  it('sphere against sphere is a 3D distance: 4 apart touches radii 2 + 2, 4.5 does not, and height counts', () => {
    expect(geometriesCollide(at(0, 0), sphere(2), 0, at(4, 0), sphere(2), 0)).toBe(true);
    expect(geometriesCollide(at(0, 0), sphere(2), 0, at(4.5, 0), sphere(2), 0)).toBe(false);
    expect(geometriesCollide(at(0, 0, 0), sphere(2), 0, at(3, 0, 3), sphere(2), 0)).toBe(false); // 4.24 apart
  });

  it('a sphere against a cylinder: beside it, over its top, and just above the reach of the sphere', () => {
    const c = cyl(10, 20);
    expect(geometriesCollide(at(11, 0, 5), sphere(2), 0, at(0, 0, 0), c, 0)).toBe(true); // 1 inside the side
    expect(geometriesCollide(at(13, 0, 5), sphere(2), 0, at(0, 0, 0), c, 0)).toBe(false);
    expect(geometriesCollide(at(0, 0, 21), sphere(2), 0, at(0, 0, 0), c, 0)).toBe(true); // 1 above the top, within the radius
    expect(geometriesCollide(at(0, 0, 23), sphere(2), 0, at(0, 0, 0), c, 0)).toBe(false);
    expect(geometriesCollide(at(0, 0, -1), sphere(2), 0, at(0, 0, 0), c, 0)).toBe(true); // below the base by less than its radius
  });

  it('a sphere against a rotated box: along the long side it touches, across the short side it does not, and turning the box swaps the two', () => {
    const b = box(20, 2, 10); // 20 long in x, 4 wide in y
    expect(geometriesCollide(at(15, 1, 3), sphere(1), 0, at(0, 0), b, 0)).toBe(true);
    expect(geometriesCollide(at(1, 15, 3), sphere(1), 0, at(0, 0), b, 0)).toBe(false);
    expect(geometriesCollide(at(15, 1, 3), sphere(1), 0, at(0, 0), b, Math.PI / 2)).toBe(false); // turned a quarter: now 4 wide in x, 40 long in y
    expect(geometriesCollide(at(1, 15, 3), sphere(1), 0, at(0, 0), b, Math.PI / 2)).toBe(true);
  });

  it('cylinder against cylinder and box against box: z spans must overlap, then the footprints', () => {
    expect(geometriesCollide(at(0, 0, 0), cyl(5, 10), 0, at(9, 0, 5), cyl(5, 10), 0)).toBe(true);
    expect(geometriesCollide(at(0, 0, 0), cyl(5, 10), 0, at(9, 0, 11), cyl(5, 10), 0)).toBe(false); // stacked clear of each other
    expect(geometriesCollide(at(0, 0, 0), box(10, 10, 10), 0, at(19, 0, 0), box(10, 10, 10), 0)).toBe(true);
    expect(geometriesCollide(at(0, 0, 0), box(10, 10, 10), 0, at(21, 0, 0), box(10, 10, 10), 0)).toBe(false);
  });
});

describe('a missile on the way (MissileAIUpdate::projectileHandleCollision)', () => {
  const ROCKET = weaponDef({
    id: 'fx.CGun', primaryDamage: 40, primaryRadius: 20, range: 600, projectile: 'fx.CMissile', delayMinTicks: 1000, delayMaxTicks: 1000, native: { projectileCollidesWith: ['enemies'] },
  });
  const missileTpl = (cfg: Record<string, unknown>): Omit<TemplateDef, 'index'> => ({
    ...SHELL, id: 'fx.CMissile', geometry: SPHERE_1, kinds: ['projectile', 'smallMissile'],
    components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('ai.missile', cfg)],
  });
  // initial 5 per tick, ignition 18 ticks (90 along), top speed 10 per tick; the sphere centres sit at height 5 like the shooter's mid-height
  const CFG = { initialVelocityPerSec: 150, maxSpeedPerSec: 300, ignitionDelayMs: 600, distanceToTargetForLock: 75, tryToFollowTarget: true };

  function run(obstacleX: number, cfg: Record<string, unknown> = CFG) {
    const w = makeCombatWorld({
      templates: [shooter('fx.CGun'), dummy(), dummy('fx.Obstacle'), missileTpl(cfg)], data: combatData([ROCKET]), realPartition: true,
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const v = w.spawn('fx.Dummy', 2, 450, 100);
    const ob = w.spawn('fx.Obstacle', 2, obstacleX, 100);
    expect(weaponsOf(s)?.fire('primary', { kind: 'object', id: v.id })).toBe(true);
    w.run(120);
    return { w, v, ob };
  }

  it('an armed missile explodes on an enemy in its path and never reaches the victim', () => {
    const { v, ob } = run(300);
    expect(hurt(ob)).toBe(true);
    expect(hurt(v)).toBe(false);
  });

  it('a missile still in its ignition delay is inert: it flies through an enemy 50 away and goes on to its target', () => {
    // ignition ends after 18 ticks at x = 100 + 5 * 18 = 190; an obstacle at x 150 (its far edge at 165 + 1) is passed while unarmed
    const { v, ob } = run(150);
    expect(hurt(ob)).toBe(false);
    expect(hurt(v)).toBe(true);
  });

  it('with the flag off (default structures) the same missile flies through the enemy', () => {
    const w = makeCombatWorld({
      templates: [shooter('fx.CGun'), dummy(), dummy('fx.Obstacle'), missileTpl(CFG)], data: combatData([{ ...ROCKET, native: {} }]), realPartition: true,
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const v = w.spawn('fx.Dummy', 2, 450, 100);
    const ob = w.spawn('fx.Obstacle', 2, 300, 100);
    expect(weaponsOf(s)?.fire('primary', { kind: 'object', id: v.id })).toBe(true);
    w.run(120);
    expect(hurt(ob)).toBe(false);
    expect(hurt(v)).toBe(true);
  });
});

describe('GarrisonHitKill: a flash-bang or a flame into a garrisoned building', () => {
  /** `test.garrison` stands in for the garrison module: it fills the slot the projectile reads and holds the occupants it is given. */
  const occupants: number[] = [];
  const fakeGarrison: ComponentFactory = {
    type: 'test.garrison', phase: 'normal', status: 'ported',
    create(obj): Component {
      obj.slots.garrison = { count: () => occupants.length, passengers: () => [...occupants], immuneToClearBuildingAttacks: false } as unknown as NonNullable<typeof obj.slots.garrison>;
      return { type: 'test.garrison', key: 'g', writeHash: () => {} };
    },
  };
  const grenade = (hitKill: object): Omit<TemplateDef, 'index'> => ({
    ...FLAT_SHELL, id: 'fx.FlatShell',
    components: [spec('body.active', { maxHealth: 100, initialHealth: 100 }), spec('dumbProjectile', { firstHeight: 0, secondHeight: 0, firstPercentIndent: 50, secondPercentIndent: 90, garrisonHitKill: hitKill })],
  });

  function build(hitKill: object) {
    occupants.length = 0;
    const w = makeCombatWorld({
      templates: [shooter('fx.CGun'), dummy(), { ...dummy('fx.Obstacle'), kinds: ['structure'], components: [...dummy('fx.Obstacle').components, spec('test.garrison')] }, { ...dummy('fx.Rifleman', 10), kinds: ['infantry'] }, grenade(hitKill)],
      data: combatData([gun(['structures'])]), realPartition: true, extraFactories: [fakeGarrison],
    });
    const s = w.spawn('fx.Shooter', 1, 100, 100);
    const v = w.spawn('fx.Dummy', 2, 400, 100);
    const ob = w.spawn('fx.Obstacle', 2, 250, 100);
    for (let i = 0; i < 3; i++) {
      const r = w.spawn('fx.Rifleman', 2, 800 + i * 5, 800);
      occupants.push(r.id);
    }
    return { w, s, v, ob };
  }
  const alive = (w: CombatWorld): number => w.world.objects().filter((o) => o.template.id === 'fx.Rifleman' && hp(o) > 0).length;

  it('kills up to `count` occupants matching the kind filter and the shell is destroyed without exploding', () => {
    const { w, s, v, ob } = build({ count: 2, fx: null, requiredKindOf: ['infantry'], forbiddenKindOf: [] });
    expect(weaponsOf(s)?.fire('primary', { kind: 'object', id: v.id })).toBe(true);
    w.run(40);
    expect(alive(w)).toBe(1);
    expect(hurt(ob)).toBe(false); // no explosion
    expect(hurt(v)).toBe(false); // and the shell did not fly on
  });

  it('a forbidden kind is spared, and with no hit-kill block the shell explodes on the building as usual', () => {
    const forbidden = build({ count: 2, fx: null, requiredKindOf: ['infantry'], forbiddenKindOf: ['infantry'] });
    expect(weaponsOf(forbidden.s)?.fire('primary', { kind: 'object', id: forbidden.v.id })).toBe(true);
    forbidden.w.run(40);
    expect(alive(forbidden.w)).toBe(3);
    expect(hurt(forbidden.ob)).toBe(true); // nobody to kill: the ordinary explosion
    const plain = build({ count: 0, fx: null, requiredKindOf: [], forbiddenKindOf: [] });
    expect(weaponsOf(plain.s)?.fire('primary', { kind: 'object', id: plain.v.id })).toBe(true);
    plain.w.run(40);
    expect(alive(plain.w)).toBe(3);
    expect(hurt(plain.ob)).toBe(true);
  });
});
