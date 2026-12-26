// FxManager against the formulas of ParticleSys.cpp: Particle::update (:358), ParticleSystem::update (:1849), the cap (:1715), slaves (:2300), systems attached to particles (:2016).
// Ranges `[v, v]` draw exactly `v`, so the numbers are hand-derived and nothing is random.
import { describe, expect, it } from 'vitest';
import { createFxManager } from '../../src/fx/manager';
import type { SpawnOptions } from '../../src/fx/types';
import { PARTICLE_STRIDE } from '../../src/fx/types';
import { context, docs, particles, system } from '../fixtures/lookA';

const spawn = (tick: number, over: Partial<SpawnOptions> = {}): SpawnOptions => ({ tick, seedParts: [tick, 1, 0, 1], at: { x: 0, y: 0, z: 0 }, ...over });
const mk = (systems: ReturnType<typeof system>[], max = 100, state: Parameters<typeof context>[0] = {}): { m: ReturnType<typeof createFxManager>; rec: ReturnType<typeof context>['rec'] } => {
  const { ctx, rec } = context(state);
  return { m: createFxManager(docs({ particles: particles(...systems) }), ctx, { maxParticles: max }), rec };
};
const only = (m: ReturnType<typeof createFxManager>): ReturnType<ReturnType<typeof createFxManager>['snapshot']>[number]['particles'] => m.snapshot().flatMap((s) => s.particles);

describe('a particle follows Particle::update', () => {
  const ballistic = system({
    id: 'Ball', velocity: { kind: 'ortho', x: [1, 1], y: [2, 2], z: [3, 3] }, gravity: 0.5, velocityDamping: [0.9, 0.9], drift: [0.1, 0, 0], burstDelay: [100, 100], lifetime: [10, 10],
    size: [2, 2], sizeRate: [0.5, 0.5], sizeRateDamping: [0.5, 0.5], angularRateZ: [0.2, 0.2], angularDamping: [0.5, 0.5],
  });

  it('adds gravity to the velocity, damps it, then moves by it plus the drift; the same tick it is made', () => {
    const { m } = mk([ballistic]);
    m.spawnSystem('Ball', spawn(0));
    m.step(0);
    // vx = 1 * 0.9, vy = 2 * 0.9, vz = (3 + 0.5) * 0.9; the position is the velocity plus the drift (0.1, 0, 0)
    const p = only(m)[0]!;
    expect([p.x, p.y, p.z].map((n) => +n.toFixed(9))).toEqual([1.0, 1.8, 3.15]);
    m.step(1);
    // vx = 0.81, vy = 1.62, vz = (3.15 + 0.5) * 0.9 = 3.285
    const q = only(m)[0]!;
    expect([q.x, q.y, q.z].map((n) => +n.toFixed(9))).toEqual([1.91, 3.42, 6.435]);
  });

  it('size grows by the size rate, which damps; the angle turns by the angular rate, which damps', () => {
    const { m } = mk([ballistic]);
    m.spawnSystem('Ball', spawn(0));
    m.step(0);
    // size 2 + 0.5, rate -> 0.25; angle 0.2, rate -> 0.1
    expect(only(m)[0]!.size).toBeCloseTo(2.5, 12);
    expect(only(m)[0]!.angle).toBeCloseTo(0.2, 12);
    m.step(1);
    expect(only(m)[0]!.size).toBeCloseTo(2.75, 12);
    expect(only(m)[0]!.angle).toBeCloseTo(0.3, 12);
  });

  it('lives `lifetime` updates: gone on the tenth, the tick it is made counting as the first', () => {
    const { m } = mk([ballistic]);
    m.spawnSystem('Ball', spawn(0));
    for (let t = 0; t <= 8; t++) m.step(t);
    expect(only(m)).toHaveLength(1);
    m.step(9);
    expect(only(m)).toHaveLength(0);
  });

  it('colour keys fade the colour and a colour scale shifts it every tick', () => {
    const s = system({
      id: 'Fade', blend: 'additive', lifetime: [50, 50], burstDelay: [100, 100],
      colorKeys: [{ rgb: [255, 255, 255], frame: 0 }, { rgb: [0, 0, 0], frame: 10 }], colorScale: [-25.5, -25.5],
    });
    const { m } = mk([s]);
    m.spawnSystem('Fade', spawn(0));
    m.step(0);
    // per tick: -0.1 from the key rate and -0.1 from the scale (-25.5 / 255); after the first update the channels are 1 - 0.2
    const p = only(m)[0]!;
    expect(p.r).toBeCloseTo(0.8, 9);
    m.step(1);
    expect(only(m)[0]!.r).toBeCloseTo(0.6, 9);
  });

  it('an additive particle that has gone black is gone; an alpha one when its alpha is under 0.02 (Particle::isInvisible)', () => {
    const add = system({ id: 'Add', blend: 'additive', lifetime: [50, 50], burstDelay: [100, 100], colorKeys: [{ rgb: [255, 255, 255], frame: 0 }, { rgb: [0, 0, 0], frame: 5 }] });
    const alpha = system({ id: 'Alpha', blend: 'alpha', lifetime: [50, 50], burstDelay: [100, 100], alphaKeys: [{ range: [1, 1], frame: 0 }, { range: [0, 0], frame: 5 }] });
    const { m } = mk([add, alpha]);
    m.spawnSystem('Add', spawn(0));
    m.spawnSystem('Alpha', spawn(0));
    for (let t = 0; t <= 3; t++) m.step(t);
    expect(only(m)).toHaveLength(2);
    for (let t = 4; t <= 6; t++) m.step(t);
    expect(only(m)).toHaveLength(0);
  });
});

describe('a system follows ParticleSystem::update', () => {
  it('waits out the initial delay, then bursts every burstDelay + 1 ticks', () => {
    const s = system({ id: 'Pulse', initialDelay: [3, 3], burstDelay: [2, 2], lifetime: [100, 100] });
    const { m } = mk([s]);
    m.spawnSystem('Pulse', spawn(0));
    const counts: number[] = [];
    for (let t = 0; t <= 12; t++) { m.step(t); counts.push(only(m).length); }
    // delay 3 uses ticks 0..2; bursts at 3, 6, 9, 12
    expect(counts).toEqual([0, 0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 4]);
  });

  it('ends after SystemLifetime ticks of emitting and once its last particle is gone', () => {
    const s = system({ id: 'Short', systemLifetime: 3, burstDelay: [0, 0], lifetime: [2, 2] });
    const { m } = mk([s]);
    m.spawnSystem('Short', spawn(0));
    const alive: number[] = [];
    for (let t = 0; t <= 7; t++) { m.step(t); alive.push(m.snapshot().length); }
    // emits at ticks 0, 1, 2 (lifetime 3, one particle each); each particle lives two updates, so the last one dies on tick 3 and the system, out of lifetime, goes with it
    expect(alive).toEqual([1, 1, 1, 0, 0, 0, 0, 0]);
    expect(m.stats.created).toBe(3);
  });

  it('stop() ends emission and keeps the particles; destroy() ends the system when they are gone', () => {
    const s = system({ id: 'Stream', burstDelay: [0, 0], lifetime: [5, 5] });
    const { m } = mk([s]);
    const h = m.spawnSystem('Stream', spawn(0));
    for (let t = 0; t <= 2; t++) m.step(t);
    expect(only(m)).toHaveLength(3);
    m.stopSystem(h);
    m.step(3);
    expect(only(m)).toHaveLength(3);
    m.destroySystem(h);
    for (let t = 4; t <= 8; t++) m.step(t);
    expect(m.snapshot()).toHaveLength(0);
  });

  it('transforms a system\'s particles by its position and rotation, velocity by the rotation only', () => {
    const s = system({ id: 'Jet', velocity: { kind: 'ortho', x: [1, 1], y: [0, 0], z: [0, 0] }, burstDelay: [100, 100] });
    const { m } = mk([s]);
    // a quarter turn about Z: +X becomes +Y
    m.spawnSystem('Jet', spawn(0, { at: { x: 10, y: 20, z: 5 }, rotation: [0, -1, 0, 1, 0, 0, 0, 0, 1] }));
    m.step(0);
    const p = only(m)[0]!;
    expect(p.x).toBeCloseTo(10, 9);
    expect(p.y).toBeCloseTo(21, 9);
    expect(p.z).toBeCloseTo(5, 9);
  });

  it('emits only above the ground when asked (IsEmitAboveGroundOnly)', () => {
    const s = system({ id: 'Dust', emitAboveGroundOnly: true, burstCount: [4, 4], volume: { kind: 'box', halfSize: [0, 0, 5] }, burstDelay: [100, 100] });
    const { ctx } = context({ ground: () => 0 });
    const m = createFxManager(docs({ particles: particles(s) }), ctx, { maxParticles: 100 });
    m.spawnSystem('Dust', spawn(0));
    m.step(0);
    for (const p of only(m)) expect(p.z + 0).toBeGreaterThanOrEqual(0);
    expect(only(m).length).toBeLessThan(4 + 1);
  });

  it('the start size rate makes each successive particle bigger, up to 50 more', () => {
    const s = system({ id: 'Grow', burstCount: [3, 3], startSizeRate: [10, 10], size: [1, 1], lifetime: [100, 100], burstDelay: [100, 100] });
    const { m } = mk([s]);
    m.spawnSystem('Grow', spawn(0));
    m.step(0);
    expect(only(m).map((p) => p.size)).toEqual([1, 11, 21]);
  });
});

describe('the cap', () => {
  it('a new particle removes the oldest of the lowest priority BELOW its own once the count is over MaxParticleCount; one of its own priority is refused', () => {
    const low = system({ id: 'Low', priority: 'weaponExplosion', burstDelay: [0, 0], lifetime: [100, 100] });
    const high = system({ id: 'High', priority: 'critical', burstDelay: [100, 100], burstCount: [3, 3], lifetime: [100, 100] });
    const { m } = mk([low, high], 4);
    m.spawnSystem('Low', spawn(0));
    for (let t = 0; t <= 7; t++) m.step(t);
    // the cap is 4; a fifth is made (the check counts what is there before the new one), the sixth wants one removed but nothing is below its own priority: refused
    expect(m.stats.particles).toBe(5);
    expect(m.stats.dropped).toBeGreaterThan(0);
    expect(m.stats.evicted).toBe(0);
    m.spawnSystem('High', spawn(8));
    m.step(8);
    // each critical particle displaces the oldest low ones
    expect(m.snapshot().find((s) => s.template === 'High')!.particles).toHaveLength(3);
    expect(m.stats.evicted).toBeGreaterThan(0);
    const low8 = m.snapshot().find((s) => s.template === 'Low')!.particles.length;
    expect(low8).toBeLessThan(5);
  });

  it('a particle that cannot make room (everything is its own priority or above) is not made', () => {
    const a = system({ id: 'A', priority: 'critical', burstCount: [5, 5], burstDelay: [100, 100], lifetime: [100, 100] });
    const b = system({ id: 'B', priority: 'weaponExplosion', burstCount: [2, 2], burstDelay: [100, 100], lifetime: [100, 100] });
    const { m } = mk([a, b], 3);
    m.spawnSystem('A', spawn(0));
    m.spawnSystem('B', spawn(0));
    m.step(0);
    // 5 critical go in (over the cap but nothing below to remove is fine only for the first through the third; the rest displace nothing below them either) and B finds no room
    const bCount = m.snapshot().find((s) => s.template === 'B')?.particles.length ?? 0;
    expect(bCount).toBe(0);
  });

  it('the preset\'s minimum priority drops low priorities', () => {
    const { ctx } = context();
    const m = createFxManager(docs({ particles: particles(system({ id: 'Low', priority: 'weaponExplosion' }), system({ id: 'Crit', priority: 'critical' })) }), ctx, { maxParticles: 100, minPriority: 5 });
    m.spawnSystem('Low', spawn(0));
    m.spawnSystem('Crit', spawn(0));
    m.step(0);
    expect(m.snapshot().map((s) => [s.template, s.particles.length])).toEqual([['Low', 0], ['Crit', 1]]);
  });
});

describe('slaves and attached systems', () => {
  it('a slave makes one particle per master particle, as big as the product of the two sizes, offset by SlavePosOffset', () => {
    const master = system({ id: 'Master', size: [4, 4], slaveSystem: 'Slave', burstDelay: [100, 100], lifetime: [100, 100] });
    const slave = system({ id: 'Slave', size: [3, 3], slaveOffset: [0, 0, 7], lifetime: [100, 100], burstDelay: [100, 100], blend: 'additive' });
    const { m } = mk([master, slave]);
    m.spawnSystem('Master', spawn(0));
    m.step(0);
    const snap = m.snapshot();
    const sl = snap.find((s) => s.template === 'Slave')!;
    const ms = snap.find((s) => s.template === 'Master')!;
    expect(ms.particles).toHaveLength(1);
    expect(sl.particles).toHaveLength(1);
    expect(sl.particles[0]!.size).toBeCloseTo(12, 9);
    expect(sl.particles[0]!.z).toBeCloseTo(7, 9);
    // the slave does not emit on its own
    m.step(1); m.step(2);
    expect(m.snapshot().find((s) => s.template === 'Slave')!.particles).toHaveLength(1);
  });

  it('a system attached to each particle follows it and ends with it', () => {
    const lead = system({ id: 'Lead', attachedSystem: 'Trail', velocity: { kind: 'ortho', x: [2, 2], y: [0, 0], z: [0, 0] }, lifetime: [4, 4], burstDelay: [100, 100] });
    const trail = system({ id: 'Trail', burstDelay: [0, 0], lifetime: [50, 50] });
    const { m } = mk([lead, trail]);
    m.spawnSystem('Lead', spawn(0));
    for (let t = 0; t <= 2; t++) m.step(t);
    const trailPts = m.snapshot().find((s) => s.template === 'Trail')!.particles;
    expect(trailPts.length).toBeGreaterThanOrEqual(2);
    // emitted at the lead particle's position, which moves 2 a tick
    expect(trailPts.map((p) => +p.x.toFixed(6))).toContain(2);
    expect(trailPts.map((p) => +p.x.toFixed(6))).toContain(4);
    for (let t = 3; t <= 12; t++) m.step(t);
    // the lead is gone (4 updates), so the trail system stopped emitting and its particles finished
    expect(m.stats.created).toBeLessThan(12);
  });

  it('a system attached to an object ends when the object is gone and stops emitting while it is out of sight', () => {
    const s = system({ id: 'Smoke', burstDelay: [0, 0], lifetime: [100, 100] });
    let state: 'live' | 'hidden' | 'gone' = 'live';
    const bones = new Map([[3, { x: 50, y: 60, z: 4, yaw: 0 }]]);
    const { m } = mk([s], 100, { bones, state: () => state });
    m.spawnSystem('Smoke', spawn(0, { attach: { objectId: 3, bone: null } }));
    for (let t = 0; t <= 2; t++) m.step(t);
    expect(m.stats.particles).toBe(3);
    expect(only(m).every((p) => Math.abs(p.x - 50) < 1e-9 && Math.abs(p.y - 60) < 1e-9)).toBe(true);
    state = 'hidden';
    for (let t = 3; t <= 5; t++) m.step(t);
    expect(m.stats.particles).toBe(3);
    state = 'live';
    m.step(6);
    expect(m.stats.particles).toBe(4);
    state = 'gone';
    for (let t = 7; t <= 130; t++) m.step(t);
    expect(m.snapshot()).toHaveLength(0);
  });
});

describe('draw', () => {
  it('buckets particles by texture, blend and kind, interpolating positions between the last two ticks', () => {
    const a = system({ id: 'A', blend: 'additive', texture: 'textures/a.png', velocity: { kind: 'ortho', x: [10, 10], y: [0, 0], z: [0, 0] }, burstDelay: [100, 100], lifetime: [100, 100] });
    const b = system({ id: 'B', blend: 'alpha', texture: 'textures/b.png', burstDelay: [100, 100], lifetime: [100, 100] });
    const missing = system({ id: 'M', texture: null, burstDelay: [100, 100], lifetime: [100, 100] });
    const { m } = mk([a, b, missing]);
    for (const n of ['A', 'B', 'M']) m.spawnSystem(n, spawn(0));
    m.step(0);
    m.step(1);
    const buckets = m.draw(0.5);
    expect(buckets.map((x) => [x.texture, x.blend, x.count]).sort()).toEqual([['textures/a.png', 'additive', 1], ['textures/b.png', 'alpha', 1]]);
    const add = buckets.find((x) => x.blend === 'additive')!;
    // the additive particle was at x = 10 after tick 0 and 20 after tick 1: halfway is 15
    expect(add.data[0]).toBeCloseTo(15, 6);
    expect(add.data.length % PARTICLE_STRIDE).toBe(0);
  });

  it('a particle with no texture in the install is not drawn, and the smudge heat haze is not drawn', () => {
    const smudge = system({ id: 'Haze', particleName: 'SMUDGE.tga', texture: 'textures/smudge.png', burstDelay: [100, 100], lifetime: [100, 100] });
    const { m } = mk([smudge]);
    m.spawnSystem('Haze', spawn(0));
    m.step(0);
    expect(m.draw(1)).toHaveLength(0);
    expect(m.stats.particles).toBe(1);
  });
});
