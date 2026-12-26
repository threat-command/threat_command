// Event and snapshot changes to FX (plan 5.1 "Dispatch"; mutations A-5, A-6, A-7). A sound nugget stands for "this FX list played", since the audio seam records what it is asked for.
import { describe, expect, it } from 'vitest';
import type { DamageFxV0, FxListV0 } from '@threat-command/packs';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { createFxDispatcher } from '../../src/fx/dispatch';
import { createFxPlayer } from '../../src/fx/fxList';
import { createFxManager } from '../../src/fx/manager';
import type { FxDocs } from '../../src/fx/types';
import { binding, bits, context, docs as mkDocs, fxLists, objectFx, particles, pose, snapshot, spawnNugget, system } from '../fixtures/lookA';

const sound = (id: string, event: string): FxListV0 => ({ id, nuggets: [{ type: 'sound', event }] });
const none = { regular: null, veteran: null, elite: null, heroic: null };

function rig(fx: FxDocs, bones?: Map<number, { x: number; y: number; z: number; yaw: number }>) {
  const { ctx, rec } = context(bones === undefined ? {} : { bones });
  const manager = createFxManager(fx, ctx, { maxParticles: 500 });
  const player = createFxPlayer(fx, manager, ctx);
  const dispatcher = createFxDispatcher(fx, player, manager, ctx);
  ctx.objectState = (id) => dispatcher.objectState(id);
  const run = (tick: number, poses: LookPose[], events: LookEvent[] = []): void => {
    dispatcher.frame({ tick, snapshot: snapshot(tick, ...poses), events });
    manager.step(tick);
  };
  return { ctx, rec, manager, player, dispatcher, run };
}
const played = (rec: ReturnType<typeof context>['rec']): string[] => rec.sounds.map((s) => s.event);

describe('weaponFired', () => {
  const fx = mkDocs({
    fxLists: fxLists(sound('FX_Reg', 'regular'), sound('FX_Vet', 'veteran'), sound('FX_Hero', 'heroic')),
    objects: objectFx({
      weapons: [{ weapon: 'zh.Gun', fireFx: { regular: 'FX_Reg', veteran: 'FX_Vet', elite: null, heroic: 'FX_Hero' }, projectileDetonationFx: none, projectileExhaust: none, projectile: false, weaponSpeed: 0, damageRadius: 0 }],
      objects: [binding('zh.Tank', { fireBones: [{ slot: 'primary', bone: 'turretms' }] })],
    }),
  });
  const fire = (source: number): LookEvent => ({ type: 'weaponFired', tick: 5, source, slot: 'primary', weapon: 'zh.Gun', barrel: 0, target: { kind: 'position', pos: { x: 0, y: 0, z: 0 } } });

  it('plays the fire FX of the shooter\'s veterancy level (VeterancyFireFX is chosen: A-6)', () => {
    const bones = new Map([[1, { x: 1, y: 2, z: 3, yaw: 0 }], [2, { x: 1, y: 2, z: 3, yaw: 0 }], [3, { x: 1, y: 2, z: 3, yaw: 0 }], [4, { x: 1, y: 2, z: 3, yaw: 0 }]]);
    const r = rig(fx, bones);
    r.run(5, [pose(1), pose(2, { veterancy: 'veteran' }), pose(3, { veterancy: 'elite' }), pose(4, { veterancy: 'heroic' })], [fire(1), fire(2), fire(3), fire(4)]);
    // elite has no list of its own and nothing falls back to the regular one (parseAllVetLevelsFXList sets all four, the Veterancy key one)
    expect(played(r.rec)).toEqual(['regular', 'veteran', 'heroic']);
  });

  it('plays at the fire bone of the object, not at its origin', () => {
    const r = rig(fx, new Map([[1, { x: 11, y: 22, z: 33, yaw: 0 }]]));
    r.run(5, [pose(1)], [fire(1)]);
    expect(r.rec.sounds[0]!.at).toEqual({ x: 11, y: 22, z: 33 });
  });

  it('does nothing for an object that is not drawn (no bone), or a weapon with no FX', () => {
    const r = rig(fx);
    r.run(5, [pose(1)], [fire(1)]);
    expect(played(r.rec)).toEqual([]);
    const r2 = rig(fx, new Map([[1, { x: 0, y: 0, z: 0, yaw: 0 }]]));
    r2.run(5, [pose(1)], [{ ...(fire(1) as Extract<LookEvent, { type: 'weaponFired' }>), weapon: 'zh.Unknown' }]);
    expect(played(r2.rec)).toEqual([]);
  });
});

describe('weaponDetonated', () => {
  const w = (projectile: boolean) => mkDocs({
    fxLists: fxLists(sound('FX_Boom', 'boom'), sound('FX_VetBoom', 'vetboom')),
    objects: objectFx({ weapons: [{ weapon: 'zh.Shell', fireFx: none, projectileDetonationFx: { regular: 'FX_Boom', veteran: 'FX_VetBoom', elite: null, heroic: null }, projectileExhaust: none, projectile, weaponSpeed: 0, damageRadius: 0 }] }),
  });
  const boom = (veteran: boolean): LookEvent => ({ type: 'weaponDetonated', tick: 9, weapon: 'zh.Shell', source: null, pos: { x: 40, y: 50, z: 1 }, veteran });

  it('plays the detonation FX where the blast landed (A-7 is the sim not emitting the event)', () => {
    const r = rig(w(true));
    r.run(9, [], [boom(false)]);
    expect(r.rec.sounds).toEqual([{ event: 'boom', at: { x: 40, y: 50, z: 1 } }]);
  });

  it('uses the veteran FX when the firer was veteran', () => {
    const r = rig(w(true));
    r.run(9, [], [boom(true)]);
    expect(played(r.rec)).toEqual(['vetboom']);
  });

  it('is for weapons that fly a projectile; an instant hit makes the event but not the FX', () => {
    const r = rig(w(false));
    r.run(9, [], [boom(false)]);
    expect(played(r.rec)).toEqual([]);
  });
});

describe('objectDied', () => {
  const fx = mkDocs({
    fxLists: fxLists(sound('FX_CarCrush', 'crush'), sound('FX_TankExplode', 'explode'), sound('FX_TankFinal', 'final'), sound('FX_TankMid', 'mid')),
    objects: objectFx({
      objects: [binding('zh.Crusader', {
        die: [{ key: 'ModuleTag_14', fx: 'FX_CarCrush', deathTypes: ['crushed', 'splatted'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [], orientToObject: true }],
        slowDeath: [{
          key: 'ModuleTag_10', type: 'SlowDeathBehavior', deathTypes: ['normal', 'burned', 'exploded'], veterancyLevels: ['regular', 'veteran', 'elite', 'heroic'], exemptStatus: [], requiredStatus: [],
          probability: 50, overkillBonusPerPercent: 0, destructionDelayTicks: 20, destructionDelayVarianceTicks: 0, initial: ['FX_TankExplode'], midpoint: ['FX_TankMid'], final: ['FX_TankFinal'],
        }],
      })],
    }),
  });
  const died = (deathType: string): LookEvent => ({ type: 'objectDied', tick: 10, victim: 1, killer: null, deathType });
  const tank = pose(1, { template: 'zh.Crusader' });

  it('a crushed tank plays the crush FX and not the explosion; one that burned plays the explosion and not the crush (A-5)', () => {
    const a = rig(fx);
    a.run(9, [tank]);
    a.run(10, [tank], [died('crushed')]);
    expect(played(a.rec)).toEqual(['crush']);
    const b = rig(fx);
    b.run(9, [tank]);
    b.run(10, [tank], [died('normal')]);
    expect(played(b.rec)).toEqual(['explode']);
  });

  it('a slow death plays its phases: initial at the death, the midpoint inside the delay, the final when the object is destroyed', () => {
    const r = rig(fx);
    r.run(9, [tank]);
    r.run(10, [tank], [died('exploded')]);
    expect(played(r.rec)).toEqual(['explode']);
    // the midpoint falls between 35 and 65 percent of the 20-tick delay
    for (let t = 11; t <= 31; t++) r.run(t, [pose(1, { template: 'zh.Crusader', dead: true })]);
    expect(played(r.rec)).toEqual(['explode', 'mid']);
    r.run(32, [], [{ type: 'objectDestroyed', tick: 32, id: 1 }]);
    expect(played(r.rec)).toEqual(['explode', 'mid', 'final']);
  });

  it('respects the veterancy filter and a status that is not there', () => {
    const f2 = mkDocs({
      fxLists: fxLists(sound('FX_A', 'a')),
      objects: objectFx({ objects: [binding('zh.Crusader', { die: [{ key: 'm', fx: 'FX_A', deathTypes: [], veterancyLevels: ['elite'], exemptStatus: ['aflame'], requiredStatus: [], orientToObject: false }] })] }),
    });
    const a = rig(f2);
    a.run(10, [tank], [died('normal')]);
    expect(played(a.rec)).toEqual([]);
    const b = rig(f2);
    const elite = pose(1, { template: 'zh.Crusader', veterancy: 'elite' });
    b.run(10, [elite], [died('normal')]);
    expect(played(b.rec)).toEqual(['a']);
    const c = rig(f2);
    c.run(10, [pose(1, { template: 'zh.Crusader', veterancy: 'elite', aflame: true })], [died('normal')]);
    expect(played(c.rec)).toEqual([]);
  });
});

describe('damage states', () => {
  const smoke = system({ id: 'Smoke', burstDelay: [0, 0], lifetime: [100, 100] });
  const fx = mkDocs({
    particles: particles(smoke),
    fxLists: fxLists(sound('FX_Collapse', 'collapse')),
    objects: objectFx({
      objects: [binding('zh.Factory', {
        transitions: [{
          key: 'ModuleTag_T', damageFxTypes: { all: true, include: [], exclude: [] }, damageParticleTypes: { all: true, include: [], exclude: [] },
          effects: [
            { state: 'reallyDamaged', kind: 'particles', index: 1, name: 'Smoke', at: { bone: 'smoke', randomBone: false, loc: null } },
            { state: 'reallyDamaged', kind: 'fx', index: 1, name: 'FX_Collapse', at: { bone: null, randomBone: false, loc: [0, 0, 0] } },
          ],
        }],
      })],
    }),
  });
  const bones = new Map([[7, { x: 5, y: 6, z: 7, yaw: 0 }]]);
  const f = (...names: string[]): LookPose => pose(7, { template: 'zh.Factory', conditions: bits(...names) });

  it('a worse state plays its FX once and starts its particle systems, which end when the state does (TransitionDamageFX)', () => {
    const r = rig(fx, bones);
    r.run(1, [f()]);
    r.run(2, [f('damaged')]);
    expect(played(r.rec)).toEqual([]);
    r.run(3, [f('reallyDamaged')]);
    expect(played(r.rec)).toEqual(['collapse']);
    for (let t = 4; t <= 6; t++) r.run(t, [f('reallyDamaged')]);
    expect(r.manager.stats.particles).toBeGreaterThanOrEqual(3);
    // the same state again does not replay the list
    expect(played(r.rec)).toEqual(['collapse']);
    // repaired to pristine: the systems are destroyed and their particles finish
    r.run(7, [f()]);
    const before = r.manager.stats.created;
    for (let t = 8; t <= 12; t++) r.run(t, [f()]);
    expect(r.manager.stats.created).toBe(before);
  });

  it('an object creation list effect is requested by the id the FX document carries: the dispatcher adds no prefix of any game (docs/plans/two-paths.md B8)', () => {
    const docs = mkDocs({
      objects: objectFx({
        objects: [binding('pk.Factory', {
          transitions: [{
            key: 'ModuleTag_T', damageFxTypes: { all: true, include: [], exclude: [] }, damageParticleTypes: { all: true, include: [], exclude: [] },
            effects: [{ state: 'reallyDamaged', kind: 'ocl', index: 1, name: 'pk.OCL_Rubble', at: { bone: null, randomBone: false, loc: [1, 2, 3] } }],
          }],
        })],
      }),
    });
    const r = rig(docs, new Map([[7, { x: 5, y: 6, z: 7, yaw: 0 }]]));
    const at = (...names: string[]): LookPose => pose(7, { template: 'pk.Factory', conditions: bits(...names) });
    r.run(1, [at()]);
    r.run(2, [at('reallyDamaged')]);
    expect(r.rec.ocl.map((o) => [o.id, o.object])).toEqual([['pk.OCL_Rubble', 7]]);
  });

  it('an object first seen already damaged gets the particle systems of its state and no one-shot FX', () => {
    const r = rig(fx, bones);
    r.run(1, [f('reallyDamaged')]);
    r.run(2, [f('reallyDamaged')]);
    expect(played(r.rec)).toEqual([]);
    expect(r.manager.stats.particles).toBeGreaterThanOrEqual(1);
  });

  it('a system on an object out of sight stops emitting and keeps its particles', () => {
    const r = rig(fx, bones);
    r.run(1, [f('reallyDamaged')]);
    r.run(2, [f('reallyDamaged')]);
    const seen = r.manager.stats.created;
    r.run(3, [pose(7, { template: 'zh.Factory', conditions: bits('reallyDamaged'), ghost: true })]);
    r.run(4, [pose(7, { template: 'zh.Factory', conditions: bits('reallyDamaged'), ghost: true })]);
    expect(r.manager.stats.created).toBe(seen);
    expect(r.manager.stats.particles).toBeGreaterThan(0);
  });
});

describe('ParticleSysBone', () => {
  const smoke = system({ id: 'Smoke', burstDelay: [0, 0], lifetime: [100, 100] });
  const fire = system({ id: 'Fire', burstDelay: [0, 0], lifetime: [100, 100] });
  const fx = mkDocs({
    particles: particles(smoke, fire),
    objects: objectFx({
      objects: [binding('zh.Factory', {
        particleDraws: [{
          module: 'ModuleTag_01', ignoreConditions: [], defaultState: 0,
          states: [
            { conditions: [[]], bones: [] },
            { conditions: [['damaged']], bones: [{ bone: 'smoke01', system: 'Smoke' }] },
            { conditions: [['reallyDamaged']], bones: [{ bone: 'smoke01', system: 'Smoke' }, { bone: 'fire01', system: 'Fire' }] },
          ],
        }],
      })],
    }),
  });
  const bones = new Map([[7, { x: 5, y: 6, z: 7, yaw: 0 }]]);

  it('starts the systems of the condition state the model shows and swaps them as the state changes', () => {
    const r = rig(fx, bones);
    const at = (...n: string[]): LookPose => pose(7, { template: 'zh.Factory', conditions: bits(...n) });
    r.run(1, [at()]); r.run(2, [at()]);
    expect(r.manager.stats.created).toBe(0);
    r.run(3, [at('damaged')]); r.run(4, [at('damaged')]);
    expect(r.manager.snapshot().map((s) => s.template)).toEqual(['Smoke']);
    r.run(5, [at('reallyDamaged')]); r.run(6, [at('reallyDamaged')]);
    // the damaged state's smoke system was destroyed (its particles finish) and the new state started its own
    expect([...new Set(r.manager.snapshot().filter((s) => s.particles.length > 0).map((s) => s.template))].sort()).toEqual(['Fire', 'Smoke']);
    expect(r.manager.snapshot().filter((s) => s.template === 'Smoke')).toHaveLength(2);
  });

  it('picks the state with the most matching conditions (SparseMatchFinder)', () => {
    const f2 = mkDocs({
      particles: particles(smoke, fire),
      objects: objectFx({
        objects: [binding('zh.Factory', {
          particleDraws: [{
            module: 'm', ignoreConditions: [], defaultState: 0,
            states: [
              { conditions: [[]], bones: [] },
              { conditions: [['reallyDamaged']], bones: [{ bone: 'a', system: 'Smoke' }] },
              { conditions: [['reallyDamaged', 'night']], bones: [{ bone: 'b', system: 'Fire' }] },
            ],
          }],
        })],
      }),
    });
    const r = rig(f2, bones);
    const p = pose(7, { template: 'zh.Factory', conditions: bits('reallyDamaged', 'night') });
    r.run(1, [p]); r.run(2, [p]);
    expect(r.manager.snapshot().filter((s) => s.particles.length > 0).map((s) => s.template)).toEqual(['Fire']);
  });
});

describe('damaged (DamageFX)', () => {
  const dfx: DamageFxV0 = {
    schema: 'gen.damage-fx/0',
    templates: [{
      id: 'TankDamageFX',
      rows: [
        { veterancy: 'all', damageType: 'default', amountForMajor: 2, majorFx: null, minorFx: null, throttleTicks: 3 },
        { veterancy: 'all', damageType: 'armorPiercing', amountForMajor: 50, majorFx: 'FX_Major', minorFx: 'FX_Minor', throttleTicks: null },
        { veterancy: 'heroic', damageType: 'default', amountForMajor: null, majorFx: 'FX_Hero', minorFx: 'FX_Hero', throttleTicks: null },
      ],
    }],
  };
  const fx = mkDocs({
    fxLists: fxLists(sound('FX_Major', 'major'), sound('FX_Minor', 'minor'), sound('FX_Hero', 'hero')),
    damage: dfx,
    objects: objectFx({ objects: [binding('zh.Tank', { damageFx: [{ conditions: [], template: 'TankDamageFX' }] })] }),
  });
  const hit = (tick: number, amount: number, damageType = 'armorPiercing', source: number | null = null): LookEvent => ({ type: 'damaged', tick, victim: 1, source, amount, damageType });

  it('picks the major FX at or above the amount and the minor below it, by damage type', () => {
    const r = rig(fx);
    r.run(1, [pose(1)], [hit(1, 60)]);
    r.run(10, [pose(1)], [hit(10, 10)]);
    expect(played(r.rec)).toEqual(['major', 'minor']);
  });

  it('throttles the same damage type for ThrottleTime ticks (ActiveBody::doDamageFX)', () => {
    const r = rig(fx);
    r.run(1, [pose(1)], [hit(1, 60), hit(1, 60)]);
    r.run(2, [pose(1)], [hit(2, 60)]);
    r.run(3, [pose(1)], [hit(3, 60)]);
    r.run(4, [pose(1)], [hit(4, 60)]);
    // the first at tick 1 plays; ticks 1..3 are throttled (3 ticks); tick 4 plays
    expect(played(r.rec)).toEqual(['major', 'major']);
  });

  it('a veteran attacker\'s rows replace the plain ones for its level', () => {
    const r = rig(fx);
    r.run(1, [pose(1), pose(2, { veterancy: 'heroic' })], [hit(1, 60, 'armorPiercing', 2)]);
    expect(played(r.rec)).toEqual(['hero']);
  });

  it('a zero-damage hit and a damage type with no FX do nothing', () => {
    const r = rig(fx);
    r.run(1, [pose(1)], [hit(1, 0)]);
    r.run(9, [pose(1)], [hit(9, 5, 'smallArms')]);
    expect(played(r.rec)).toEqual([]);
  });
});

describe('FX list nuggets', () => {
  it('a particle nugget makes Count systems on a ring about the point and rotates the offset with the object', () => {
    const smoke = system({ id: 'Puff', burstDelay: [100, 100], lifetime: [100, 100] });
    const list: FxListV0 = { id: 'FX_Ring', nuggets: [spawnNugget('Puff', { count: 4, offset: [10, 0, 2], radius: [0, 0], orientToObject: true })] };
    const fx = mkDocs({ particles: particles(smoke), fxLists: fxLists(list) });
    const r = rig(fx);
    r.player.play('FX_Ring', { x: 100, y: 100, z: 0, tick: 3, yaw: Math.PI / 2, sourceId: 1, ordinal: 1 });
    r.manager.step(3);
    const ps = r.manager.snapshot().flatMap((s) => s.particles);
    expect(ps).toHaveLength(4);
    // the offset (10, 0) turned a quarter circle is (0, 10)
    for (const p of ps) { expect(p.x).toBeCloseTo(100, 9); expect(p.y).toBeCloseTo(110, 9); expect(p.z).toBeCloseTo(2, 9); }
  });

  it('sound, view shake, light pulse and scorch go to their seams', () => {
    const list: FxListV0 = {
      id: 'FX_All',
      nuggets: [
        { type: 'sound', event: 'Boom' }, { type: 'viewShake', shake: 'severe' },
        { type: 'lightPulse', color: [255, 128, 0], radius: 40, radiusAsPercentOfObjectSize: 0, increaseTicks: 3, decreaseTicks: 9 },
        { type: 'terrainScorch', scorch: 'random', radius: 25 },
      ],
    };
    const r = rig(mkDocs({ fxLists: fxLists(list) }));
    r.player.play('FX_All', { x: 5, y: 6, z: 7, tick: 4, sourceId: 2, ordinal: 1 });
    expect(r.rec.sounds).toEqual([{ event: 'Boom', at: { x: 5, y: 6, z: 7 } }]);
    expect(r.rec.shakes).toEqual([{ kind: 'severe', at: { x: 5, y: 6 } }]);
    expect(r.rec.lights).toEqual([{ x: 5, y: 6, z: 7, color: [255, 128, 0], radius: 40, increaseTicks: 3, decreaseTicks: 9, startTick: 4 }]);
    expect(r.rec.decals.counters().scorches).toBe(1);
    expect(r.rec.decals.calls.scorch[0]).toMatchObject({ x: 5, y: 6, radius: 25, kind: 'random' });
  });

  it('an unknown list or system is reported once and plays nothing', () => {
    const r = rig(mkDocs({ fxLists: fxLists({ id: 'FX_Bad', nuggets: [spawnNugget('NoSuchSystem')] }) }));
    r.player.play('FX_Nope', { x: 0, y: 0, z: 0, tick: 1, sourceId: 1, ordinal: 1 });
    r.player.play('FX_Nope', { x: 0, y: 0, z: 0, tick: 1, sourceId: 1, ordinal: 2 });
    r.player.play('FX_Bad', { x: 0, y: 0, z: 0, tick: 1, sourceId: 1, ordinal: 3 });
    r.manager.step(1);
    expect(r.rec.diag.filter((l) => l.includes('FX_Nope'))).toHaveLength(1);
    expect(r.rec.diag.filter((l) => l.includes('NoSuchSystem'))).toHaveLength(1);
  });
});
