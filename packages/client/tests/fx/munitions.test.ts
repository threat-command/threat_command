// Flying munitions (docs/plans/2050-projectiles.md decision 3.6, gate 12): a shot that launches a projectile object is drawn with its tracer's look AT that object, from the muzzle to wherever the
// object goes, and never as a second tracer. Zero Hour's tracers name no look, and draw exactly as before.
import { describe, expect, it } from 'vitest';
import type { FxListV0, FxNuggetV0, ObjectFxV0 } from '@threat-command/packs';
import type { LookEvent, LookPose, LookSnapshot } from '../../src/look/contracts';
import { createFxDispatcher } from '../../src/fx/dispatch';
import { createFxPlayer } from '../../src/fx/fxList';
import { createFxManager } from '../../src/fx/manager';
import { MUZZLE_EASE_TICKS, createMunitions, muzzleWeight } from '../../src/fx/munitions';
import type { MunitionPoses } from '../../src/fx/munitions';
import type { FxDocs, TracerDraw } from '../../src/fx/types';
import { binding, context, docs as mkDocs, fxLists, objectFx, particles, pose, system } from '../fixtures/lookA';

const SHOOTER = 1;
const SHELL = 50;
const MUZZLE = { x: 10, y: 0, z: 8 };

const tracer = (o: Partial<Extract<FxNuggetV0, { type: 'tracer' }>> = {}): FxNuggetV0 => ({
  type: 'tracer', tracer: 'gen.Tracer', bone: null, speed: 10, decayAt: 1, length: 12, width: 3, color: [255, 200, 100], probability: 1, ...o,
});
const none = { regular: null, veteran: null, elite: null, heroic: null };
const fireRow = (weapon: string, list: string): ObjectFxV0['weapons'][number] => ({
  weapon, fireFx: { regular: list, veteran: list, elite: list, heroic: list }, projectileDetonationFx: none, projectileExhaust: none, projectile: true, weaponSpeed: 0, damageRadius: 0,
});

/** A snapshot with distinct current and previous poses (the fixture's own `snapshot` makes them the same). */
function snap(tick: number, cur: LookPose[], prev: LookPose[] = cur): LookSnapshot {
  return { tick, cur: new Map(cur.map((p) => [p.id, p])), prev: new Map(prev.map((p) => [p.id, p])), kindsOf: () => [] };
}
const at = (id: number, x: number, y = 0, z = 0): LookPose => pose(id, { template: 'u2050.Shot', x, y, z });

/** The real dispatcher, player and manager over one fire list, with the shooter's muzzle at `MUZZLE`. */
function rig(nuggets: FxNuggetV0[], weapon = 'u2050.Weapon_Artillery') {
  const fire: FxListV0 = { id: 'gen.fx.Fire.Test', nuggets };
  const fx: FxDocs = mkDocs({
    particles: particles(system({ id: 'gen.TrailPuff', oneShot: true, lifetime: [20, 20] })),
    fxLists: fxLists(fire), objects: objectFx({ weapons: [fireRow(weapon, fire.id)], objects: [binding('u2050.Tank')] }),
  });
  const { ctx, rec } = context({ bones: new Map([[SHOOTER, { ...MUZZLE, yaw: 0 }]]) });
  const manager = createFxManager(fx, ctx, { maxParticles: 500 });
  // every system the player asks for, by name (the trail puffs)
  const spawned: string[] = [];
  const spawn = manager.spawnSystem.bind(manager);
  manager.spawnSystem = (name, o) => { spawned.push(name); return spawn(name, o); };
  const player = createFxPlayer(fx, manager, ctx);
  const dispatcher = createFxDispatcher(fx, player, manager, ctx);
  ctx.objectState = (id) => dispatcher.objectState(id);
  const shooter = pose(SHOOTER, { template: 'u2050.Tank', x: 0, y: 0, z: 0 });
  /** One render frame at `tick + alpha` over snapshot `s`, as the particle subsystem runs it; the drawn tracers. */
  const frame = (s: LookSnapshot, events: LookEvent[] = [], alpha = 0): TracerDraw[] => {
    dispatcher.frame({ tick: s.tick, snapshot: s, events });
    manager.step(s.tick);
    player.step(s.tick, s);
    return player.tracers(s.tick, alpha, s);
  };
  const launch = (tick: number, projectile = SHELL): LookEvent => ({ type: 'projectileLaunched', tick, projectile, source: SHOOTER, weapon });
  const fired = (tick: number): LookEvent => ({ type: 'weaponFired', tick, source: SHOOTER, slot: 'primary', weapon, barrel: 0, target: { kind: 'position', pos: { x: 200, y: 0, z: 0 } } });
  return { player, manager, rec, spawned, shooter, frame, launch, fired };
}

describe('a shot that launches a projectile is drawn at the projectile', () => {
  it('draws the look of its tracer at the object, and no tracer of its own (no second tracer for the shot)', () => {
    const r = rig([tracer({ look: 'shell', trail: 'gen.TrailPuff' })]);
    // the sim emits the launch, then the shot, in the same tick (weaponSet.ts fireAt)
    const first = r.frame(snap(10, [r.shooter, at(SHELL, 4, 0, 6)], [r.shooter]), [r.launch(10), r.fired(10)], 0.5);
    expect(r.player.stats.tracers).toBe(0);
    expect(r.player.stats.munitions).toBe(1);
    expect(first.length).toBe(1);
    expect(first[0]?.look).toBe('shell');
    // without the snapshot (an old caller) nothing is drawn at all: the tracer really was dropped, not just hidden behind the munition
    expect(r.player.tracers(10, 0.5)).toEqual([]);
  });

  it('leaves the muzzle, eases onto the object\'s own path, then is exactly where the object is', () => {
    const r = rig([tracer({ look: 'missile' })]);
    // the sim made the shell at the shooter's centre and it is 4 along at its first snapshot; the muzzle is 10 ahead and 8 up
    const t0 = r.frame(snap(10, [r.shooter, at(SHELL, 4, 0, 2)], [r.shooter]), [r.launch(10), r.fired(10)], 0);
    expect(t0).toEqual([]); // on the shot's own instant the body has no length yet: it is at the muzzle
    const early = r.frame(snap(10, [r.shooter, at(SHELL, 4, 0, 2)], [r.shooter]), [], 0.4)[0] as TracerDraw;
    // its head is still mostly at the muzzle
    const w = muzzleWeight(0.4);
    expect(early.x1).toBeCloseTo(4 + (MUZZLE.x - 4) * w, 9);
    expect(early.z1).toBeCloseTo(2 + (MUZZLE.z - 2) * w, 9);
    // the body never reaches back past the muzzle
    expect(Math.hypot(early.x1 - early.x0, early.z1 - early.z0)).toBeLessThanOrEqual(Math.hypot(early.x1 - MUZZLE.x, early.z1 - MUZZLE.z) + 1e-9);
    // from the ease on, the head is the object's interpolated pose exactly
    let x = 4;
    let last: TracerDraw | undefined;
    for (let t = 11; t <= 10 + MUZZLE_EASE_TICKS + 2; t++) {
      const prev = at(SHELL, x, 0, 2);
      x += 15;
      last = r.frame(snap(t, [r.shooter, at(SHELL, x, 0, 2)], [r.shooter, prev]), [], 0.5)[0];
    }
    expect(last?.x1).toBeCloseTo(x - 7.5, 9);
    expect(last?.z1).toBeCloseTo(2, 9);
    // and its body lies along the flight, its full length behind the head
    expect(last?.x0).toBeCloseTo((last?.x1 as number) - 12, 9);
    expect(last?.y0).toBeCloseTo(0, 9);
  });

  it('follows the object wherever it goes (a homing missile turns, a shell lands where the sim lands it)', () => {
    const r = rig([tracer({ look: 'missile' })]);
    r.frame(snap(10, [r.shooter, at(SHELL, 4)], [r.shooter]), [r.launch(10), r.fired(10)]);
    // the object turns hard left, away from where the shot was aimed (200, 0)
    const path = [[4, 0], [20, 0], [30, 10], [32, 30], [30, 55]] as const;
    let d: TracerDraw | undefined;
    for (let i = 1; i < path.length; i++) {
      const [px, py] = path[i - 1] as readonly [number, number];
      const [cx, cy] = path[i] as readonly [number, number];
      d = r.frame(snap(10 + i + MUZZLE_EASE_TICKS, [r.shooter, at(SHELL, cx, cy)], [r.shooter, at(SHELL, px, py)]), [], 1)[0];
    }
    expect(d?.x1).toBeCloseTo(30, 9);
    expect(d?.y1).toBeCloseTo(55, 9);
    // heading north-ish now: the tail is south of the head
    expect((d?.y1 as number) - (d?.y0 as number)).toBeGreaterThan(8);
  });

  it('is drawn only while the object is in the snapshot: a detonated (or fogged) munition is not drawn, and a destroyed one is forgotten', () => {
    const r = rig([tracer({ look: 'shell' })]);
    r.frame(snap(10, [r.shooter, at(SHELL, 4)], [r.shooter]), [r.launch(10), r.fired(10)], 0.5);
    expect(r.frame(snap(11, [r.shooter, at(SHELL, 20)], [r.shooter, at(SHELL, 4)]), [], 0.5).length).toBe(1);
    // out of sight: in neither list of the snapshot, so not drawn, but remembered for when it comes back
    expect(r.frame(snap(12, [r.shooter], [r.shooter]), [], 0.5)).toEqual([]);
    expect(r.player.stats.munitions).toBe(1);
    expect(r.frame(snap(13, [r.shooter, at(SHELL, 60)], [r.shooter, at(SHELL, 50)]), [], 0.5).length).toBe(1);
    // it detonates: destroyed
    expect(r.frame(snap(14, [r.shooter], [r.shooter, at(SHELL, 60)]), [{ type: 'objectDestroyed', tick: 14, id: SHELL }], 0.5)).toEqual([]);
    expect(r.player.stats.munitions).toBe(0);
  });

  it('leaves one trail puff per tick where it was, as the tracer did, and none once it is gone', () => {
    const r = rig([tracer({ look: 'missile', trail: 'gen.TrailPuff' })]);
    r.frame(snap(10, [r.shooter, at(SHELL, 4)], [r.shooter]), [r.launch(10), r.fired(10)]);
    const puffs = (): number => r.spawned.filter((n) => n === 'gen.TrailPuff').length;
    expect(puffs()).toBe(0);
    let x = 4;
    for (let t = 11; t <= 14; t++) {
      const prev = at(SHELL, x);
      x += 10;
      // two frames in each tick: still one puff per tick
      r.frame(snap(t, [r.shooter, at(SHELL, x)], [r.shooter, prev]), [], 0.2);
      r.frame(snap(t, [r.shooter, at(SHELL, x)], [r.shooter, prev]), [], 0.7);
    }
    expect(puffs()).toBe(4);
    r.frame(snap(15, [r.shooter], [r.shooter, at(SHELL, x)]), [{ type: 'objectDestroyed', tick: 15, id: SHELL }]);
    r.frame(snap(16, [r.shooter], [r.shooter]));
    expect(puffs()).toBe(4);
  });

  it('a fire list with two tracers draws one munition and no tracer', () => {
    const r = rig([tracer({ look: 'bolt' }), tracer({ look: 'bolt', probability: 1 })]);
    const d = r.frame(snap(10, [r.shooter, at(SHELL, 30)], [r.shooter]), [r.launch(10), r.fired(10)], 0.9);
    expect(r.player.stats.tracers).toBe(0);
    expect(d.length).toBe(1);
  });

  it('a launch with no shot of its own (a power\'s creation list) still draws the weapon\'s look at the projectile, from where it is', () => {
    const r = rig([tracer({ look: 'missile' })]);
    r.frame(snap(10, [r.shooter, at(SHELL, 4)], [r.shooter]), [r.launch(10)]);
    expect(r.player.stats.munitions).toBe(1);
    const d = r.frame(snap(11, [r.shooter, at(SHELL, 24)], [r.shooter, at(SHELL, 4)]), [], 0.5)[0] as TracerDraw;
    expect(d.x1).toBeCloseTo(14, 9);
    expect(d.x1 - d.x0).toBeCloseTo(12, 9);
  });

  it('a weapon that launches nothing still draws its tracer as before', () => {
    const r = rig([tracer({ look: 'shell' })]);
    const d = r.frame(snap(10, [r.shooter], [r.shooter]), [r.fired(10)], 0.5);
    expect(r.player.stats.tracers).toBe(1);
    expect(r.player.stats.munitions).toBe(0);
    expect(d.length).toBe(1);
  });
});

describe('Zero Hour is unchanged', () => {
  it('a tracer with no look stays a tracer even when its weapon launches a projectile (the projectile has its own model)', () => {
    const r = rig([tracer({ speed: 20, length: 10 })], 'zh.MissileWeapon');
    const d = r.frame(snap(10, [r.shooter, at(SHELL, 4)], [r.shooter]), [r.launch(10), r.fired(10)], 0.5);
    expect(r.player.stats.tracers).toBe(1);
    expect(r.player.stats.munitions).toBe(0);
    expect(d.length).toBe(1);
    expect(d[0]?.look).toBe('bolt');
    // the tracer flies its own path from the muzzle, as before: not drawn at the projectile
    expect(d[0]?.x0).toBeCloseTo(MUZZLE.x, 9);
  });
});

describe('the munition set on its own', () => {
  const poses = (cur: [number, number, number, number][], prev: [number, number, number, number][] = []): MunitionPoses => ({
    cur: new Map(cur.map(([id, x, y, z]) => [id, { x, y, z }])), prev: new Map(prev.map(([id, x, y, z]) => [id, { x, y, z }])),
  });
  const look = { look: 'missile' as const, width: 2, length: 10, color: [255, 255, 255] as const, trail: null };

  it('binds a projectile once', () => {
    const m = createMunitions();
    expect(m.bind(7, look, null, 0, 1, 1)).toBe(true);
    expect(m.bind(7, { ...look, look: 'shell' }, null, 0, 1, 2)).toBe(false);
    const out: TracerDraw[] = [];
    m.step(1, poses([[7, 10, 0, 0]], [[7, 0, 0, 0]]), () => 'live', () => undefined);
    m.draws(1, 0.5, poses([[7, 10, 0, 0]], [[7, 0, 0, 0]]), out);
    expect(out.map((d) => d.look)).toEqual(['missile']);
  });

  it('tilts with an arc: a shell going up then down points up then down', () => {
    const m = createMunitions();
    m.bind(7, look, null, 0, 1, 1);
    const pitch = (d: TracerDraw): number => Math.atan2(d.z1 - d.z0, Math.hypot(d.x1 - d.x0, d.y1 - d.y0));
    const up = poses([[7, 20, 0, 12]], [[7, 10, 0, 4]]);
    m.step(1, up, () => 'live', () => undefined);
    const a: TracerDraw[] = [];
    m.draws(1, 0.9, up, a);
    const down = poses([[7, 70, 0, 2]], [[7, 60, 0, 10]]);
    m.step(2, down, () => 'live', () => undefined);
    m.step(3, down, () => 'live', () => undefined);
    const b: TracerDraw[] = [];
    m.draws(3, 0.9, down, b);
    expect(pitch(a[0] as TracerDraw)).toBeGreaterThan(0.5);
    expect(pitch(b[0] as TracerDraw)).toBeLessThan(-0.5);
  });

  it('the muzzle weight is 1 at the shot and 0 once the ease is over', () => {
    expect(muzzleWeight(0)).toBe(1);
    expect(muzzleWeight(MUZZLE_EASE_TICKS / 2)).toBeCloseTo(0.5, 9);
    expect(muzzleWeight(MUZZLE_EASE_TICKS)).toBe(0);
    expect(muzzleWeight(MUZZLE_EASE_TICKS + 3)).toBe(0);
  });
});
