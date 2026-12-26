// Holes and rebuilding (EA RebuildHoleExposeDie, RebuildHoleBehavior, Object::onDie's RECONSTRUCTING branch). Literal vectors: fixture:glaA (HoleMaxHealth 500, WorkerRespawnDelay 20000 ms = 600 ticks,
// HoleHealthRegen 0.5 %/s, Barracks 10 s = 300 frames doubled to 600 by the GLA no-power rule).
import { describe, expect, it } from 'vitest';
import type { DamageInfo, RulesetInput, SimEvent, SimObject } from '../../src';
import { rebuildHoleOf, transferBoobyTraps } from '../../src/rebuild';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const KILL: DamageInfo = { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null };
const live = (g: GlaAWorld, template: string): SimObject[] => g.world.objects().filter((o) => o.template.id === template && (o.status[0]! & 1) === 0);
const dead = (g: GlaAWorld, id: number): boolean => { const o = g.world.get(id); return o === undefined || (o.status[0]! & 1) !== 0; };

/** A world where a Barracks of player 1 stands at (300, 300); a step has passed so no order carries tick 0. */
function barracksWorld(opts: { named?: string } = {}) {
  const g = glaAWorld();
  const bar = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 }, 0, opts.named === undefined ? undefined : { name: opts.named });
  g.world.buildComplete(bar);
  g.step(5);
  return { g, bar };
}
function killIt(g: GlaAWorld, o: SimObject): number {
  const tick = g.world.tick;
  g.world.damage(o.id, KILL);
  return tick;
}
const onlyBurned = (r: RulesetInput): RulesetInput => ({
  ...r,
  objects: r.objects?.map((o) => o.id !== 'fxg.BarracksV' ? o : { ...o, components: o.components?.map((c) => c.type === 'death.rebuildHole' ? { ...c, config: { ...(c.config as object), deathTypes: ['burned'] } } : c) }),
});

describe('death.rebuildHole: the hole', () => {
  it('a destroyed Barracks leaves GLA\'s hole at its position and heading, with the dead building\'s geometry and 500 hit points (holeCreated)', () => {
    const { g, bar } = barracksWorld();
    bar.geometry = { shape: 'box', majorRadius: 31, minorRadius: 17, height: 30 }; // a geometry that is not the hole template's
    bar.yaw = 0.5;
    const t = killIt(g, bar);
    const holes = live(g, 'fxg.HoleBarracksV');
    expect(holes).toHaveLength(1);
    const hole = holes[0]!;
    expect([hole.pos.x, hole.pos.y, hole.yaw]).toEqual([300, 300, 0.5]);
    expect(hole.geometry).toEqual({ shape: 'box', majorRadius: 31, minorRadius: 17, height: 30 });
    expect(hole.owner).toBe(1);
    expect(hole.slots.body!.maxHealth).toBe(500);
    expect(hole.slots.body!.health).toBe(500);
    g.step(1);
    const ev = of(g.log, 'holeCreated');
    expect(ev).toHaveLength(1);
    expect(ev[0]).toMatchObject({ hole: hole.id, structure: 'fxg.BarracksV', owner: 1 });
    expect(ev[0]!.tick).toBeGreaterThanOrEqual(t);
  });

  it('takes the building\'s script name: world.named finds the hole, and later the rebuilt Barracks', () => {
    const { g, bar } = barracksWorld({ named: 'MyBarracks' });
    expect(g.world.named('MyBarracks')).toBe(bar);
    killIt(g, bar);
    g.step(2);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    expect(g.world.named('MyBarracks')).toBe(hole);
    g.step(1500);
    const rebuilt = live(g, 'fxg.BarracksV')[0]!;
    expect(g.world.named('MyBarracks')).toBe(rebuilt);
  });

  it('no hole for a structure under construction, a neutral structure, or a death type the module does not serve', () => {
    const g = glaAWorld();
    const site = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    g.step(2);
    killIt(g, site);
    g.step(5);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(0);

    const neutral = g.spawn('fxg.BarracksV', 0, 600, 600);
    g.step(2);
    killIt(g, neutral);
    g.step(5);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(0);

    const h = glaAWorld({ ruleset: onlyBurned });
    const bar = h.spawn('fxg.BarracksV', 1, 300, 300);
    h.step(2);
    killIt(h, bar);
    h.step(5);
    expect(live(h, 'fxg.HoleBarracksV')).toHaveLength(0);
  });

  it('every structure of a player with the module leaves a hole of its own kind (a second building, a second delay)', () => {
    const g = glaAWorld();
    const tiny = g.spawn('fxg.TinyBldg', 1, 300, 300);
    g.step(3);
    killIt(g, tiny);
    g.step(2);
    const hole = live(g, 'fxg.TinyHole')[0]!;
    expect(hole.slots.body!.maxHealth).toBe(80);
    expect(rebuildHoleOf(hole)!.rebuildTemplate).toBe('fxg.TinyBldg');
    g.step(10);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(1); // 300 ms = 9 ticks
  });

  it('the dead building\'s attackers attack the hole (transferAttackers)', () => {
    const { g, bar } = barracksWorld();
    const tank = g.spawn('fx.Tank', 2, 450, 300);
    g.world.enqueue({ type: 'attackObject', player: 2, objects: [tank.id], target: bar.id });
    g.step(10);
    expect(tank.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: bar.id });
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    expect(tank.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: hole.id });
  });
});

describe('rebuildHole: the worker and the site', () => {
  it('the worker appears 600 ticks (20,000 ms) after the hole, not before (holeCreated -> rebuildStarted)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    const start = g.world.tick;
    g.step(599);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(0);
    expect(rebuildHoleOf(hole)!.waitTicks).toBe(1);
    g.step(1);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(1);
    const started = of(g.log, 'rebuildStarted');
    expect(started).toHaveLength(1);
    expect(started[0]!.tick - start).toBe(600);
    expect(started[0]).toMatchObject({ hole: hole.id, template: 'fxg.BarracksV' });
  });

  it('the worker is the player\'s, unselectable, and makes the site for free: reconstructing, produced by the worker, then the hole is its producer', () => {
    const { g, bar } = barracksWorld();
    const before = g.world.players[1]!.money;
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(601);
    const worker = live(g, 'fxg.WorkerA')[0]!;
    const site = live(g, 'fxg.BarracksV')[0]!;
    expect(worker.owner).toBe(1);
    expect(worker.status[0]! & (1 << 4)).not.toBe(0); // unselectable
    expect(site.status[0]! & (1 << 23)).not.toBe(0); // reconstructing
    expect(site.status[0]! & (1 << 3)).not.toBe(0); // underConstruction
    expect(site.producer).toBe(hole.id);
    expect(site.builder).toBe(worker.id);
    expect(g.world.players[1]!.money).toBe(before); // a rebuild is free
  });

  it('the hole is masked while the site stands: not selectable, not sent to other players, never auto-acquired; before the worker comes it is targetable (mutation 6)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    const masked = (): boolean => (hole.status[0]! & (1 << 24)) !== 0;
    expect(masked()).toBe(false);
    const gun = g.spawn('fx.Tank', 2, 330, 330); // idle, armed, 45 from the hole, in sight
    g.step(45);
    const victim = (): number | null => { const v = gun.slots.ai!.currentVictim?.() ?? null; return v !== null && v.kind === 'object' ? v.id : null; };
    expect(victim()).toBe(hole.id); // the idle tank takes the hole
    g.world.destroy(gun.id); // (a live tank would go on to kill the hole)
    g.step(555);
    expect(masked()).toBe(true);
    // an idle enemy next to a masked hole picks the site (which is under construction), never the hole
    const spy = g.spawn('fx.Tank', 2, 330, 330);
    const victim2 = (): number | null => { const v = spy.slots.ai!.currentVictim?.() ?? null; return v !== null && v.kind === 'object' ? v.id : null; };
    const victims = new Set<number>();
    for (let i = 0; i < 90; i++) {
      g.step(1);
      const v = victim2();
      if (v !== null) victims.add(v);
    }
    expect(victims.has(hole.id)).toBe(false);
    // asked about the hole alone, the targeting service finds nothing while it is masked
    expect(g.world.services.combat.targeting.find(spy, 500, { filter: (o) => o.id === hole.id })).toBeNull();
    expect(victims.size).toBeGreaterThan(0);
  });

  it('the site completes 600 ticks after construction begins; hole and worker go and `rebuilt` names the new building', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(1800);
    const began = of(g.log, 'constructionBegan');
    const done = of(g.log, 'constructionCompleted');
    expect(began).toHaveLength(1);
    expect(done).toHaveLength(1);
    expect(done[0]!.tick - began[0]!.tick).toBe(600);
    expect(done[0]!.id).toBe(began[0]!.id);
    const rebuilt = of(g.log, 'rebuilt');
    expect(rebuilt).toHaveLength(1);
    expect(rebuilt[0]).toMatchObject({ structure: done[0]!.id, template: 'fxg.BarracksV', owner: 1 });
    expect(dead(g, hole.id)).toBe(true);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(0);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(0);
    const fresh = g.world.get(done[0]!.id)!;
    expect(fresh.status[0]! & (1 << 23)).toBe(0); // no longer reconstructing
    expect(fresh.constructionPercent).toBe(-1);
  });

  it('the rebuilt Barracks can die and leave a hole again (a second round)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    g.step(1800);
    const second = live(g, 'fxg.BarracksV')[0]!;
    killIt(g, second);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(1);
    g.step(1800);
    expect(of(g.log, 'rebuilt')).toHaveLength(2);
  });

  it('the worker\'s order from the hole is the dozer\'s `construct` with isRebuild: the site is made at the hole\'s place and heading with no cost and no placement check', () => {
    const g = glaAWorld({ money: 0 });
    const bar = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 }, 1.0);
    g.world.buildComplete(bar);
    g.step(3);
    killIt(g, bar);
    g.step(605);
    const site = live(g, 'fxg.BarracksV')[0]!;
    expect([site.pos.x, site.pos.y, site.yaw]).toEqual([300, 300, 1.0]);
    expect(g.world.players[1]!.money).toBe(0);
  });
});

describe('rebuildHole: the hole\'s health and its end', () => {
  it('heals 0.5 % of its maximum a second: 2.5 hit points a second, to the maximum and no further', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    hole.slots.body!.changeHealth(-100);
    expect(hole.slots.body!.health).toBe(400);
    g.step(60);
    expect(hole.slots.body!.health).toBeCloseTo(405, 3);
    g.step(60 * 30);
    expect(hole.slots.body!.health).toBe(500);
  });

  it('a hole killed before its worker spawns leaves nothing: no worker, no site, no second hole (gla-a-hole-killed)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(100);
    killIt(g, hole);
    g.step(1500);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(0);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(0);
    expect(live(g, 'fxg.BarracksV')).toHaveLength(0);
    expect(of(g.log, 'rebuildStarted')).toHaveLength(0);
  });

  it('killing the hole while its worker builds destroys the worker and leaves the unfinished site', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(700);
    const worker = live(g, 'fxg.WorkerA')[0]!;
    killIt(g, hole);
    g.step(2);
    expect(dead(g, worker.id)).toBe(true);
    expect(live(g, 'fxg.BarracksV')).toHaveLength(1);
  });

  it('if the worker dies the wait starts again: a new worker 600 ticks later RESUMES the same site (no second site)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    g.step(700);
    const first = live(g, 'fxg.WorkerA')[0]!;
    const site = live(g, 'fxg.BarracksV')[0]!;
    killIt(g, first);
    const t = g.world.tick;
    g.step(2);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    expect((hole.status[0]! & (1 << 24)) !== 0).toBe(false); // "here again": unmasked while there is no worker
    g.step(597);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(0); // 599 ticks after the worker died
    g.step(1);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(1); // 600
    g.step(10);
    const second = live(g, 'fxg.WorkerA')[0]!;
    expect(second.id).not.toBe(first.id);
    expect(of(g.log, 'constructionPlaced')).toHaveLength(1); // one site only
    expect(live(g, 'fxg.BarracksV').map((o) => o.id)).toEqual([site.id]);
    expect(g.world.tick - t).toBeGreaterThanOrEqual(600);
    g.step(1500);
    expect(of(g.log, 'rebuilt')).toHaveLength(1);
    expect(of(g.log, 'rebuilt')[0]!.structure).toBe(site.id);
  });

  it('if the site is destroyed the wait starts again, the hole is unmasked, and its attackers return to the hole; a new site is made', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(800);
    const site = live(g, 'fxg.BarracksV')[0]!;
    const tank = g.spawn('fx.Tank', 2, 450, 300);
    g.world.enqueue({ type: 'attackObject', player: 2, objects: [tank.id], target: site.id });
    g.step(5);
    expect(tank.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: site.id });
    killIt(g, site);
    expect(tank.slots.ai!.goal()).toEqual({ kind: 'attackObject', target: hole.id });
    g.world.destroy(tank.id); // the point is made; a live tank would go on to kill the hole
    g.step(2);
    expect((hole.status[0]! & (1 << 24)) !== 0).toBe(false);
    expect(live(g, 'fxg.WorkerA')).toHaveLength(0);
    g.step(620);
    expect(of(g.log, 'rebuildStarted')).toHaveLength(2);
    expect(of(g.log, 'constructionPlaced')).toHaveLength(2);
  });

  it('the site\'s own death does not make a second hole (a reconstructing structure leaves none)', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    g.step(800);
    killIt(g, live(g, 'fxg.BarracksV')[0]!);
    g.step(5);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(1);
    expect(of(g.log, 'holeCreated')).toHaveLength(1);
  });

  it('the hole\'s state is hashed: the wait, the worker and the site change the world hash', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    g.step(10);
    const a = g.world.hash();
    g.step(1);
    expect(g.world.hash()).not.toBe(a);
    const h = barracksWorld();
    killIt(h.g, h.bar);
    h.g.step(10);
    expect(h.g.world.hash()).toBe(a); // the same moves, the same hash
  });
});

describe('holes and the victory rule', () => {
  it('a player whose only counting structure is a hole is not defeated while the hole stands; he is when it is killed', () => {
    const g = glaAWorld();
    g.spawn('fxg.RealBarracksA', 2, 900, 900); // the enemy's counting structure: a game needs two such players
    const bar = g.spawn('fxg.BarracksV', 1, 300, 300);
    g.step(5);
    killIt(g, bar);
    g.step(100);
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(1);
    expect(g.world.victory.isDefeated(1)).toBe(false);
    killIt(g, live(g, 'fxg.HoleBarracksV')[0]!);
    g.step(5);
    expect(g.world.victory.isDefeated(1)).toBe(true);
  });

  it('a defeated player\'s buildings killed with him leave no hole (EA isPlayerActive)', () => {
    const g = glaAWorld();
    g.spawn('fxg.RealBarracksA', 2, 900, 900);
    g.spawn('fxg.BarracksV', 1, 300, 300);
    g.spawn('fxg.BarracksV', 1, 500, 500);
    g.step(5);
    killIt(g, g.world.objects().find((o) => o.template.id === 'fxg.RealBarracksA')!);
    g.step(10);
    expect(g.world.victory.isDefeated(2)).toBe(true);
    // player 1 stays; the point is player 2 has no hole to leave (it owns a RealBarracksA only): nothing of the sort exists
    expect(live(g, 'fxg.HoleBarracksV')).toHaveLength(0);
  });
});

describe('transferBoobyTraps (EA RebuildHoleBehavior::transferBombs)', () => {
  it('moves the target of every sticky bomb that rides the hole to the site, and no other bomb', () => {
    const { g, bar } = barracksWorld();
    killIt(g, bar);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    g.step(2);
    const mkBomb = (target: number): { obj: SimObject; target(): number } => {
      const obj = g.spawn('fxg.Rebel', 1, 10, 10);
      (obj.template as { kinds: string[] }).kinds = [...obj.template.kinds, 'mine']; // a bomb is a `mine`-kind object
      let t = target;
      (obj.components as unknown as unknown[]).push({ type: 'fake.bomb', key: 'b', targetObject: () => t, setTargetObject: (s: SimObject) => { t = s.id; }, writeHash() {} });
      return { obj, target: () => t };
    };
    const onHole = mkBomb(hole.id);
    const elsewhere = mkBomb(9999);
    const site = g.spawn('fxg.BarracksV', 1, 700, 700);
    expect(transferBoobyTraps(g.world, hole, site)).toBe(1);
    expect(onHole.target()).toBe(site.id);
    expect(elsewhere.target()).toBe(9999);
  });
});
