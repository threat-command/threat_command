// The dispatcher on the stock FX documents (Look milestone WP-A acceptance 3): a Crusader's death plays its FX list, a War Factory going reallyDamaged starts its smoke, a shot plays its fire FX.
// Local only: the documents are built from solar.io's install (READ ONLY) by the importer, never committed.
import { beforeAll, expect, it } from 'vitest';
import { BASE, ZH, defineRealGuard, describeReal } from '../../../importer/tests/realdata/env';
import { buildSkinDoc, openGameData } from '@threat-command/importer';
import { fsDirectory } from '../../../importer/src/node';
import { createFxDispatcher } from '../../src/fx/dispatch';
import { createFxPlayer } from '../../src/fx/fxList';
import { createFxManager } from '../../src/fx/manager';
import type { FxDocs } from '../../src/fx/types';
import type { LookEvent, LookPose } from '../../src/look/contracts';
import { bits, context, pose, snapshot } from '../fixtures/lookA';

defineRealGuard();
const d = describeReal;

d('real data: the FX dispatcher', () => {
  let docs: FxDocs;
  beforeAll(async () => {
    const data = await openGameData(fsDirectory(ZH as string), fsDirectory(BASE as string), { profile: 'stock' });
    const ctx = { data, session: null, text: null };
    docs = {
      particles: (await buildSkinDoc(ctx, 'particles')) as FxDocs['particles'], fxLists: (await buildSkinDoc(ctx, 'fxLists')) as FxDocs['fxLists'],
      damage: (await buildSkinDoc(ctx, 'damageFx')) as FxDocs['damage'], objects: (await buildSkinDoc(ctx, 'objectFx')) as FxDocs['objects'],
    };
  }, 120_000);

  function rig(bones: Map<number, { x: number; y: number; z: number; yaw: number }>) {
    const { ctx, rec } = context({ bones });
    const manager = createFxManager(docs, ctx, { maxParticles: 3000 });
    const player = createFxPlayer(docs, manager, ctx);
    const dispatcher = createFxDispatcher(docs, player, manager, ctx);
    ctx.objectState = (id) => dispatcher.objectState(id);
    const run = (tick: number, poses: LookPose[], events: LookEvent[] = []): void => { dispatcher.frame({ tick, snapshot: snapshot(tick, ...poses), events }); manager.step(tick); };
    return { rec, manager, run };
  }

  it('a Crusader that is crushed plays its FXListDie list (FX_CarCrush); one that is shot dies through its SlowDeathBehavior lists instead', () => {
    const tank = pose(1, { template: 'zh.AmericaTankCrusader' });
    const a = rig(new Map());
    a.run(9, [tank]);
    a.run(10, [tank], [{ type: 'objectDied', tick: 10, victim: 1, killer: null, deathType: 'crushed' }]);
    const crush = docs.fxLists!.lists.find((l) => l.id === 'FX_CarCrush')!;
    expect(crush.nuggets.length).toBeGreaterThan(0);
    expect(a.rec.sounds.length + a.manager.stats.created + a.rec.shakes.length + a.rec.lights.length).toBeGreaterThan(0);
    const b = rig(new Map());
    b.run(9, [tank]);
    b.run(10, [tank], [{ type: 'objectDied', tick: 10, victim: 1, killer: null, deathType: 'normal' }]);
    for (let t = 11; t <= 10; t++) b.run(t, [tank]);
    // the initial phase of the module that was picked played: FX_GenericTankDeathEffect or FX_CrusaderCatchFire made particle systems or a sound
    expect(b.manager.stats.created + b.rec.sounds.length).toBeGreaterThan(0);
    expect(a.rec.sounds.map((s) => s.event)).not.toEqual(b.rec.sounds.map((s) => s.event));
  });

  it('a War Factory that goes reallyDamaged starts its smoke systems and they stay until it is repaired', () => {
    const wf = (...n: string[]): LookPose => pose(7, { template: 'zh.AmericaWarFactory', conditions: bits(...n) });
    const bones = new Map([[7, { x: 500, y: 500, z: 20, yaw: 0 }]]);
    const r = rig(bones);
    r.run(1, [wf()]); r.run(2, [wf()]);
    const before = r.manager.stats.created;
    r.run(3, [wf('reallyDamaged')]);
    for (let t = 4; t <= 40; t++) r.run(t, [wf('reallyDamaged')]);
    expect(r.manager.stats.created).toBeGreaterThan(before);
    const names = new Set(r.manager.snapshot().map((s) => s.template));
    expect(names.size).toBeGreaterThan(0);
    // repaired: the smoke of the state stops, so fewer particles are made over the same time (the pristine draw state's own systems go on)
    const damagedRate = r.manager.stats.created - before;
    r.run(41, [wf()]);
    const created = r.manager.stats.created;
    for (let t = 42; t <= 80; t++) r.run(t, [wf()]);
    expect(r.manager.stats.created - created).toBeLessThan(damagedRate);
  });

  it('a Crusader\'s shot plays the weapon\'s fire FX at its fire bone and the shell\'s detonation FX where it lands', () => {
    const bones = new Map([[1, { x: 100, y: 100, z: 8, yaw: 0 }]]);
    const r = rig(bones);
    const tank = pose(1, { template: 'zh.AmericaTankCrusader' });
    r.run(5, [tank]);
    r.run(6, [tank], [{ type: 'weaponFired', tick: 6, source: 1, slot: 'primary', weapon: 'zh.CrusaderTankGun', barrel: 0, target: { kind: 'position', pos: { x: 300, y: 100, z: 0 } } }]);
    const fired = r.manager.stats.created;
    expect(fired).toBeGreaterThan(0);
    r.run(20, [tank], [{ type: 'weaponDetonated', tick: 20, weapon: 'zh.CrusaderTankGun', source: 1, pos: { x: 300, y: 100, z: 0 }, veteran: false }]);
    expect(r.manager.stats.created).toBeGreaterThan(fired);
  });
});
