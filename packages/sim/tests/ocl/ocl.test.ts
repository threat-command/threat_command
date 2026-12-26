// The object creation list runtime (plan 6.3; docs/components/ocl.md; ObjectCreationList.cpp GenericObjectCreationNugget::reallyCreate).
// Expected random numbers come from a SECOND generator loaded with the world's state before the call and drawn in the order the
// document lists (R3 to R12), so the tests check the draws as well as the results. All numbers are typed by hand from the fixture.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject, Vec3, World } from '../../src';
import { createRng, forceVector, hasStatus } from '../../src';
import vectors from '../vectors/ocl.json';
import { makeCWorld } from '../fixtures/baseC';

const TWO_PI = 6.283185307179586;
const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: 'objectCreated' } & { type: T }> => e.type === type) as Extract<SimEvent, { type: T }>[];

/** A generator in the world's current state: it will draw what the world draws next. */
const replay = (world: World) => {
  const r = createRng(0);
  r.setState(world.rng.getState());
  return r;
};

/** Records every `applyForce` call on objects created from now on, by creation order. */
function recordForces(world: World): Vec3[][] {
  const forces: Vec3[][] = [];
  const create = world.create.bind(world);
  world.create = (...args: Parameters<World['create']>): SimObject => {
    const o = create(...args);
    const p = o.slots.physics;
    if (p !== undefined) {
      const mine: Vec3[] = [];
      forces.push(mine);
      const apply = p.applyForce.bind(p);
      p.applyForce = (f: Vec3): void => {
        mine.push({ x: f.x, y: f.y, z: f.z });
        apply(f);
      };
    }
    return o;
  };
  return forces;
}

const ctxAt = (o: SimObject, extra: { target?: number } = {}) => ({ source: o, pos: { x: o.pos.x, y: o.pos.y, z: o.pos.z }, yaw: o.yaw, owner: o.owner, ...extra });

describe('createObject: placement dispositions', () => {
  it('likeExisting: the object appears at the source plus the offset turned by the source yaw, with the source yaw (GEN-C-O1)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1, 400, 400);
    src.yaw = Math.PI / 2;
    const ids = w.world.services.ocl.run('fx.C.OclLike', ctxAt(src));
    expect(ids).toHaveLength(1);
    const o = w.world.get(ids[0] as number) as SimObject;
    expect(o.template.id).toBe('fx.C.Rider');
    expect(o.pos.x).toBeCloseTo(400, 9); // offset (10, 0) turned a quarter circle is (0, 10)
    expect(o.pos.y).toBeCloseTo(410, 9);
    expect(o.yaw).toBe(Math.PI / 2);
    expect(o.owner).toBe(1);
    expect(o.producer).toBe(src.id);
  });

  it('the owner is the one the caller names, not the source owner', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const ids = w.world.services.ocl.run('fx.C.OclLike', { ...ctxAt(src), owner: 2 });
    expect((w.world.get(ids[0] as number) as SimObject).owner).toBe(2);
  });

  it('onGroundAligned (the importer default): on the ground at the point, with a random yaw drawn after the pick and the health (GEN-C-O2)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1, 400, 400, 0);
    const r = replay(w.world);
    r.int(0, 0); // pick
    r.real(1, 1); // health
    const yaw = r.real(0, TWO_PI);
    const ids = w.world.services.ocl.run('fx.C.OclGround', ctxAt(src));
    const o = w.world.get(ids[0] as number) as SimObject;
    expect(o.yaw).toBe(yaw);
    expect(o.pos.z).toBe(0);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('an empty disposition list leaves the object where it was made and draws no placement numbers', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1, 400, 400, 0);
    const r = replay(w.world);
    r.int(0, 0);
    r.real(1, 1);
    const ids = w.world.services.ocl.run('fx.C.OclNone', ctxAt(src));
    const o = w.world.get(ids[0] as number) as SimObject;
    expect([o.pos.x, o.pos.y, o.yaw]).toEqual([400, 400, 0]);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('the placement runs the dispositions in EA order: inheritVelocity before likeExisting (GEN-C-O3)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1, 400, 400);
    (src.slots.physics as { velocity: Vec3 }).velocity.x = 3;
    (src.slots.physics as { velocity: Vec3 }).velocity.y = -2;
    const forces = recordForces(w.world);
    const ids = w.world.services.ocl.run('fx.C.OclInherit', ctxAt(src));
    expect(forces[0]).toEqual([{ x: 3, y: -2, z: 0 }]);
    expect((w.world.get(ids[0] as number) as SimObject).pos.x).toBe(400);
  });
});

describe('createObject: forces', () => {
  it('sendItFlying (intensity 2): per object the pick, the health, three spin draws, then x and y in +-8 and z in [1.98, 6] (GEN-C-O4)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const forces = recordForces(w.world);
    const r = replay(w.world);
    const expected: Vec3[] = [];
    for (let i = 0; i < 4; i++) {
      r.int(0, 0);
      r.real(1, 1);
      const spin = (Math.PI / 32) * 2; // spin rate not given: (pi / 32) * intensity
      r.real(-spin, spin);
      r.real(-spin, spin);
      r.real(-spin, spin);
      expected.push({ x: r.real(-8, 8), y: r.real(-8, 8), z: r.real(6 * 0.33, 6) });
    }
    w.world.services.ocl.run('fx.C.OclFlying', ctxAt(src));
    expect(forces.map((f) => f[0])).toEqual(expected);
    for (const f of expected) expect(f.z).toBeGreaterThanOrEqual(1.98);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('sendItUp (intensity 2): x and y in +-4, z in [6, 8]', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const forces = recordForces(w.world);
    const r = replay(w.world);
    r.int(0, 0);
    r.real(1, 1);
    const spin = (Math.PI / 32) * 2;
    r.real(-spin, spin);
    r.real(-spin, spin);
    r.real(-spin, spin);
    const expected = { x: r.real(-4, 4), y: r.real(-4, 4), z: r.real(6, 8) };
    w.world.services.ocl.run('fx.C.OclUp', ctxAt(src));
    expect(forces[0]).toEqual([expected]);
    expect(expected.z).toBeGreaterThanOrEqual(6);
    expect(expected.z).toBeLessThanOrEqual(8);
  });

  it('sendItOut (intensity 2): a random yaw, the ground height, then a flat push of up to +-8 (GEN-C-O5)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const forces = recordForces(w.world);
    const r = replay(w.world);
    const expected: { yaw: number; f: Vec3 }[] = [];
    for (let i = 0; i < 3; i++) {
      r.int(0, 0);
      r.real(1, 1);
      const yaw = r.real(0, TWO_PI);
      expected.push({ yaw, f: { x: r.real(-8, 8), y: r.real(-8, 8), z: 0 } });
    }
    const ids = w.world.services.ocl.run('fx.C.OclOut', ctxAt(src));
    expect(forces.map((f) => f[0])).toEqual(expected.map((e) => e.f));
    expect(ids.map((id) => (w.world.get(id) as SimObject).yaw)).toEqual(expected.map((e) => e.yaw));
  });

  it('randomForce: angle, pitch, magnitude in that order; the vector is mag * (cos p cos a, cos p sin a, sin p) (GEN-C-O6)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const forces = recordForces(w.world);
    const r = replay(w.world);
    r.int(0, 0);
    r.real(1, 1);
    r.real(0, 0); // spin rate 0 was not given: the intensity is 0, so the rate is 0 and the three draws are in [0, 0]
    r.real(0, 0);
    r.real(0, 0);
    const angle = r.real(0, TWO_PI);
    const pitch = r.real((30 * Math.PI) / 180, (60 * Math.PI) / 180);
    const mag = r.real(4, 8);
    w.world.services.ocl.run('fx.C.OclRandom', ctxAt(src));
    const f = (forces[0] as Vec3[])[0] as Vec3;
    expect(f.x).toBeCloseTo(mag * Math.cos(pitch) * Math.cos(angle), 6);
    expect(f.y).toBeCloseTo(mag * Math.cos(pitch) * Math.sin(angle), 6);
    expect(f.z).toBeCloseTo(mag * Math.sin(pitch), 6);
    const length = Math.sqrt(f.x * f.x + f.y * f.y + f.z * f.z);
    expect(length).toBeGreaterThanOrEqual(4 - 1e-9);
    expect(length).toBeLessThanOrEqual(8 + 1e-9);
    const elevation = (Math.asin(f.z / length) * 180) / Math.PI;
    expect(elevation).toBeGreaterThanOrEqual(30 - 1e-6);
    expect(elevation).toBeLessThanOrEqual(60 + 1e-6);
  });

  it('an object without physics takes no force, and its spin draws are not made either (GEN-C-O15)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const r = replay(w.world);
    r.int(0, 0);
    r.real(1, 1);
    const ids = w.world.services.ocl.run('fx.C.OclFlyBunker', ctxAt(src));
    expect((w.world.get(ids[0] as number) as SimObject).slots.physics).toBeUndefined();
    expect(w.world.rng.getState()).toEqual(r.getState());
  });
});

describe('createObject: the other fields', () => {
  it('count and pick: each of six objects draws a pick from the name list (GEN-C-O7)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const r = replay(w.world);
    const names: string[] = [];
    for (let i = 0; i < 6; i++) {
      names.push((['fx.C.Rider', 'fx.C.Veteran'] as const)[r.int(0, 1)] as string);
      r.real(1, 1);
    }
    const ids = w.world.services.ocl.run('fx.C.OclMulti', ctxAt(src));
    expect(ids.map((id) => (w.world.get(id) as SimObject).template.id)).toEqual(names);
    expect(new Set(names).size).toBe(2); // the vector is not trivially one name
  });

  it('health: 50 percent makes a 100 point object start at 50, and 100 percent leaves it whole', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const half = w.world.get(w.world.services.ocl.run('fx.C.OclHealth', ctxAt(src))[0] as number) as SimObject;
    expect(half.slots.body?.health).toBe(50);
    const whole = w.world.get(w.world.services.ocl.run('fx.C.OclLike', ctxAt(src))[0] as number) as SimObject;
    expect(whole.slots.body?.health).toBe(100);
  });

  it('inheritsVeterancy: a trainable object takes the source level (GEN-C-O8)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Veteran', 1);
    src.slots.experience?.setLevel('elite');
    const o = w.world.get(w.world.services.ocl.run('fx.C.OclVet', ctxAt(src))[0] as number) as SimObject;
    expect(o.slots.experience?.level).toBe('elite');
    const plain = w.world.get(w.world.services.ocl.run('fx.C.OclLike', ctxAt(src))[0] as number) as SimObject;
    expect(plain.slots.experience?.level).toBe('regular');
  });

  it('minLifetime / maxLifetime override the object lifetime (90 ticks becomes 30) (GEN-C-O9)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const debris = w.world.get(w.world.services.ocl.run('fx.C.OclLife', ctxAt(src))[0] as number) as SimObject;
    w.run(29);
    expect(hasStatus(debris.status, 'dying')).toBe(false);
    w.run(1);
    expect(hasStatus(debris.status, 'dying')).toBe(true);
  });

  it('putInContainer: the container is made first and returned first, with the object inside it (GEN-C-O10)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const ids = w.world.services.ocl.run('fx.C.OclInTruck', ctxAt(src));
    expect(ids).toHaveLength(2);
    const container = w.world.get(ids[0] as number) as SimObject;
    const inside = w.world.get(ids[1] as number) as SimObject;
    expect(container.template.id).toBe('fx.C.Truck');
    expect(inside.containedBy).toBe(container.id);
    expect(container.slots.contain?.passengers()).toEqual([inside.id]);
  });

  it('spreadFormation draws the ring radius between the pick and the health, per object (GEN-C-O11)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const r = replay(w.world);
    for (let i = 0; i < 2; i++) {
      r.int(0, 0);
      r.real(10, 20); // minRadius between the two distances
      r.real(0, 2 * Math.PI); // findPositionAround start angle (WP-B ring search)
      r.real(1, 1);
    }
    w.world.services.ocl.run('fx.C.OclSpread', ctxAt(src));
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('skipIfSignificantlyAirborne: nothing is made when the source is more than 9 x gravity above the ground (GEN-C-O12)', () => {
    const w = makeCWorld();
    const grounded = w.make('fx.C.Truck', 1, 400, 400, 0);
    expect(w.world.services.ocl.run('fx.C.OclAirborne', ctxAt(grounded))).toHaveLength(1);
    const flying = w.make('fx.C.Truck', 1, 500, 500, 50);
    const r = replay(w.world);
    expect(w.world.services.ocl.run('fx.C.OclAirborne', ctxAt(flying))).toEqual([]);
    expect(w.world.rng.getState()).toEqual(r.getState()); // and no number is drawn
  });

  it('requiresLivePlayer: nothing is made for a player with no live object left', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 2);
    expect(w.world.services.ocl.run('fx.C.OclLive', ctxAt(src))).toHaveLength(1);
    for (const o of w.world.objects()) if (o.owner === 2) w.world.destroy(o.id); // the source and what the first run made
    expect(w.world.services.ocl.run('fx.C.OclLive', ctxAt(src))).toEqual([]);
  });

  it('containInsideSourceObject puts the object into the source container; a full one stillbirths it (GEN-C-O13)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const ids = w.world.services.ocl.run('fx.C.OclContain', ctxAt(src));
    const o = w.world.get(ids[0] as number) as SimObject;
    expect(o.containedBy).toBe(src.id);
    expect(src.slots.contain?.passengers()).toEqual([o.id]);
    expect(o.owner).toBe(1);
    // full: two more fit, the fourth does not
    w.world.services.ocl.run('fx.C.OclContain', ctxAt(src));
    w.world.services.ocl.run('fx.C.OclContain', ctxAt(src));
    const refused = w.world.get(w.world.services.ocl.run('fx.C.OclContain', ctxAt(src))[0] as number) as SimObject;
    expect(hasStatus(refused.status, 'destroyed')).toBe(true);
    expect(refused.containedBy).toBeNull();
    expect(src.slots.contain?.used()).toBe(3);
    // a source without a container stillbirths too
    const plain = w.make('fx.C.Rider', 1);
    const dead = w.world.get(w.world.services.ocl.run('fx.C.OclContain', ctxAt(plain))[0] as number) as SimObject;
    expect(hasStatus(dead.status, 'destroyed')).toBe(true);
  });
});

describe('the other nuggets and the runtime', () => {
  it('steps run in list order and the ids come back in creation order', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const ids = w.world.services.ocl.run('fx.C.OclTwo', ctxAt(src));
    expect(ids.map((id) => (w.world.get(id) as SimObject).template.id)).toEqual(['fx.C.Veteran', 'fx.C.Rider']);
    expect(ids[0]).toBeLessThan(ids[1] as number);
    expect((w.world.get(ids[1] as number) as SimObject).pos.y).toBe(410);
  });

  it('fireWeapon: the weapon hits the target object at its position (40 damage on a 100 point victim)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1, 400, 400);
    const victim = w.make('fx.C.Rider', 2, 420, 400);
    w.world.services.ocl.run('fx.C.OclWeapon', ctxAt(src, { target: victim.id }));
    expect(victim.slots.body?.health).toBe(60);
  });

  it('attack: the source is sent to attack the target position', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Rider', 1, 400, 400); // armed, so the attack state holds
    const victim = w.make('fx.C.Rider', 2, 450, 430);
    w.world.services.ocl.run('fx.C.OclAttack', ctxAt(src, { target: victim.id }));
    expect(src.slots.ai?.goal()).toEqual({ kind: 'attackPosition', to: { x: 450, y: 430 } });
  });

  it('applyRandomForce: the source takes a force from the same formula and three spin draws follow (GEN-C-O14)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const forces = recordForces(w.world);
    const phys = src.slots.physics as { applyForce(f: Vec3): void };
    const seen: Vec3[] = [];
    const apply = phys.applyForce.bind(phys);
    phys.applyForce = (f: Vec3): void => {
      seen.push({ ...f });
      apply(f);
    };
    const r = replay(w.world);
    const angle = r.real(0, TWO_PI);
    const pitch = r.real(Math.PI / 4, Math.PI / 4);
    const mag = r.real(5, 5);
    r.real(0, 0);
    r.real(0, 0);
    r.real(0, 0);
    w.world.services.ocl.run('fx.C.OclForce', ctxAt(src));
    expect(forces).toEqual([]);
    expect(seen).toHaveLength(1);
    expect((seen[0] as Vec3).x).toBeCloseTo(mag * Math.cos(pitch) * Math.cos(angle), 9);
    expect((seen[0] as Vec3).z).toBeCloseTo(5 * Math.sin(Math.PI / 4), 9);
    expect(w.world.rng.getState()).toEqual(r.getState());
  });

  it('an unknown list makes nothing; a list run for a source still reports itself (the M4 event)', () => {
    const w = makeCWorld();
    const src = w.make('fx.C.Truck', 1);
    const r = replay(w.world);
    expect(w.world.services.ocl.run('fx.C.Nope', ctxAt(src))).toEqual([]);
    expect(w.world.rng.getState()).toEqual(r.getState());
    w.world.services.ocl.run('fx.C.OclLike', ctxAt(src));
    const events = w.world.step().events;
    expect(ofType(events, 'oclRequested').map((e) => [e.source, e.ocl])).toEqual([[src.id, 'fx.C.Nope'], [src.id, 'fx.C.OclLike']]);
    expect(ofType(events, 'objectCreated').filter((e) => e.template === 'fx.C.Rider')).toHaveLength(1);
  });

  it('a run without a source object makes the objects for the caller owner and reports nothing', () => {
    const w = makeCWorld();
    const ids = w.world.services.ocl.run('fx.C.OclLike', { source: null, pos: { x: 300, y: 300, z: 0 }, yaw: 0, owner: 2 });
    const o = w.world.get(ids[0] as number) as SimObject;
    expect([o.owner, o.pos.x, o.pos.y, o.producer]).toEqual([2, 310, 300, null]);
    expect(ofType(w.world.step().events, 'oclRequested')).toEqual([]);
  });
});

describe('vectors (tests/vectors/ocl.json)', () => {
  it('forceVector gives the stated vectors (GEN-C-O16)', () => {
    expect(vectors.forceVector.length).toBeGreaterThanOrEqual(5);
    for (const v of vectors.forceVector) {
      const f = forceVector(v.angle, v.pitch, v.mag);
      expect(f.x).toBeCloseTo(v.force[0] as number, 9);
      expect(f.y).toBeCloseTo(v.force[1] as number, 9);
      expect(f.z).toBeCloseTo(v.force[2] as number, 9);
    }
  });

  it('every force a disposition pushes stays inside the stated ranges, over many objects (GEN-C-O17)', () => {
    const lists: Record<string, string> = { sendItFlying: 'fx.C.OclFlying', sendItUp: 'fx.C.OclUp', sendItOut: 'fx.C.OclOut' };
    expect(vectors.dispositionRanges.length).toBeGreaterThanOrEqual(3);
    for (const row of vectors.dispositionRanges) {
      const w = makeCWorld({ seed: 7 });
      const src = w.make('fx.C.Truck', 1);
      const forces = recordForces(w.world);
      for (let i = 0; i < 25; i++) w.world.services.ocl.run(lists[row.disposition] as string, ctxAt(src));
      const pushed = forces.flatMap((f) => f);
      expect(pushed.length).toBeGreaterThanOrEqual(25);
      let spreadX = 0;
      for (const f of pushed) {
        expect(Math.abs(f.x)).toBeLessThanOrEqual(row.horizontal);
        expect(Math.abs(f.y)).toBeLessThanOrEqual(row.horizontal);
        expect(f.z).toBeGreaterThanOrEqual(row.vertical[0] as number);
        expect(f.z).toBeLessThanOrEqual(row.vertical[1] as number);
        spreadX = Math.max(spreadX, Math.abs(f.x));
      }
      expect(spreadX).toBeGreaterThan(row.horizontal / 2); // the range is used, not just its middle
    }
  });
});
