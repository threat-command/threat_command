// `productionExit.spawnPoint` with the Stinger Site's `spawn` (EA SpawnPointProductionExitUpdate.cpp:55-170, SpawnBehavior): three soldiers stand at the model's SpawnPoint bones, held where they
// are; a dead one is replaced `SpawnReplaceDelay` (30,000 ms = 900 ticks) after it is noticed, on the point it freed. Literal vectors: fixture:glaA fxg.StingerSite at (400, 400), points
// (+20, 0), (-20, 0), (0, +20) in the building's own frame.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { spawnPointExitOf } from '../../src/production/spawnPointExit';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const soldiers = (g: GlaAWorld): SimObject[] => g.world.objects().filter((o) => o.template.id === 'fxg.StingerSoldier' && ((o.status[0] ?? 0) & 1) === 0);
const at = (o: SimObject): string => `${o.pos.x.toFixed(2)},${o.pos.y.toFixed(2)}`;
const HELD = 1 << 3; // disabled word 0: default, hacked, emp, HELD
void HELD;
const isHeld = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & (1 << 3)) !== 0;
const created = (log: readonly SimEvent[]): number => log.filter((e) => e.type === 'objectCreated' && (e as { template: string }).template === 'fxg.StingerSoldier').length;

function site(yaw = 0) {
  const g = glaAWorld();
  const s = g.spawn('fxg.StingerSite', 1, 400, 400, yaw);
  g.step(30);
  return { g, s };
}

describe('productionExit.spawnPoint', () => {
  it('the site makes three Stinger soldiers, each on its own spawn point: (420, 400), (380, 400), (400, 420)', () => {
    const { g, s } = site();
    const list = soldiers(g);
    expect(list).toHaveLength(3);
    expect(list.map(at)).toEqual(['420.00,400.00', '380.00,400.00', '400.00,420.00']);
    expect(list.every((o) => o.owner === 1 && o.producer === s.id)).toBe(true);
    expect(spawnPointExitOf(s)!.occupiers()).toEqual(list.map((o) => o.id));
  });

  it('the points turn with the building: a quarter turn puts them at (400, 420), (400, 380), (380, 400)', () => {
    const { g } = site(Math.PI / 2);
    const pts = soldiers(g).map((o) => [Math.round(o.pos.x), Math.round(o.pos.y)]);
    expect(pts).toEqual([[400, 420], [400, 380], [380, 400]]);
  });

  it('the soldiers are HELD (EA "You are stuck here, little man"): they take the building\'s heading and never walk, 600 ticks later they are where they were', () => {
    const { g, s } = site(0.5);
    expect(soldiers(g).every(isHeld)).toBe(true);
    expect(soldiers(g).every((o) => o.yaw === s.yaw)).toBe(true);
    const before = soldiers(g).map(at);
    g.step(600);
    expect(soldiers(g).map(at)).toEqual(before);
  });

  it('a held soldier still shoots: an enemy in range loses health', () => {
    const { g } = site();
    const enemy = g.spawn('fx.Tank', 2, 490, 400); // east, in line with the soldiers' heading (a held body cannot turn)
    g.step(200);
    expect(enemy.slots.body!.health).toBeLessThan(400);
  });

  it('no fourth soldier is ever made, and the exit has no free door (reserveDoor null)', () => {
    const { g, s } = site();
    g.step(1500);
    expect(soldiers(g)).toHaveLength(3);
    expect(created(g.log)).toBe(3);
    const exit = s.slots.exit!;
    expect(exit.reserveDoor(g.world.content.template('fxg.StingerSoldier')!)).toBeNull();
  });

  it('a dead soldier is replaced 900 ticks (30,000 ms) after it is noticed - not before - on the point it freed', () => {
    const { g } = site();
    const victim = soldiers(g)[1]!; // the (380, 400) one
    const place = at(victim);
    g.world.damage(victim.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    const t = g.world.tick;
    g.step(890);
    expect(soldiers(g)).toHaveLength(2);
    g.step(45); // noticed within 15 ticks (the spawn tick), then 900
    expect(soldiers(g)).toHaveLength(3);
    const fresh = soldiers(g).reduce((a, b) => (b.id > a.id ? b : a));
    expect(at(fresh)).toBe(place);
    expect(isHeld(fresh)).toBe(true);
    const made = g.log.find((e) => e.type === 'objectCreated' && (e as { template: string }).template === 'fxg.StingerSoldier' && e.tick > t)!;
    expect(made.tick - t).toBeGreaterThanOrEqual(900);
    expect(made.tick - t).toBeLessThanOrEqual(930);
  });

  it('two dead soldiers are both replaced, each on its own point', () => {
    const { g } = site();
    const [a, , c] = soldiers(g) as [SimObject, SimObject, SimObject];
    const places = [at(a), at(c)];
    for (const o of [a, c]) g.world.damage(o.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    g.step(960);
    expect(soldiers(g)).toHaveLength(3);
    expect(soldiers(g).map(at).sort()).toEqual(['380.00,400.00', ...places].sort());
  });

  it('a site still under construction makes no soldier until it is complete', () => {
    const g = glaAWorld({ money: 3000 });
    const w = g.spawn('fxg.WorkerA', 1, 380, 400);
    g.world.enqueue({ type: 'build', player: 1, objects: [w.id], template: 'fxg.StingerSite', pos: { x: 440, y: 400 }, yaw: 0 });
    g.step(300);
    expect(soldiers(g)).toHaveLength(0);
    g.step(900);
    expect(soldiers(g)).toHaveLength(3);
  });

  it('an exit whose points are all taken ignores a unit it is handed (EA: "thought it had room but then failed")', () => {
    const { g, s } = site();
    const stray = g.spawn('fxg.Rebel', 1, 100, 100);
    s.slots.exit!.exitObject(stray, 0);
    expect(stray.pos.x).toBe(100);
    expect(((stray.disabled[0] ?? 0) & (1 << 3)) !== 0).toBe(false);
  });

  it('the exit is part of the state hash: a soldier gone changes it; the same moves give the same hash', () => {
    const a = site();
    const b = site();
    expect(a.g.world.hash()).toBe(b.g.world.hash());
    const victim = soldiers(a.g)[0]!;
    a.g.world.damage(victim.id, { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null });
    a.g.step(40);
    b.g.step(40);
    expect(a.g.world.hash()).not.toBe(b.g.world.hash());
  });

  it('the terrain height is the point\'s: the soldier stands on the ground', () => {
    const { g } = site();
    expect(soldiers(g).every((o) => o.pos.z === 0)).toBe(true);
  });

  it('the spawn points are a config, not a model: a site with one point holds one soldier', () => {
    const g = glaAWorld({
      ruleset: (r) => ({
        ...r,
        objects: r.objects?.map((o) => o.id !== 'fxg.StingerSite' ? o : { ...o, components: o.components?.map((c) => c.type === 'productionExit.spawnPoint' ? { ...c, config: { ...(c.config as object), spawnPoints: [{ x: 30, y: 30, z: 0 }] } } : c) }),
      }),
    });
    g.spawn('fxg.StingerSite', 1, 400, 400);
    g.step(1200);
    expect(soldiers(g)).toHaveLength(1);
    expect(at(soldiers(g)[0]!)).toBe('430.00,430.00');
  });
});
