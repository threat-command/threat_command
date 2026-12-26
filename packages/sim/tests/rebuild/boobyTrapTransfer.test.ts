// transferBoobyTraps (EA RebuildHoleBehavior::transferBombs, RebuildHoleBehavior.cpp:165-184) on the REAL sticky-bomb component, not a stand-in: a booby trap that rides a rebuild hole moves to the
// site the hole's worker starts (StickyBombUpdate::setTargetObject, StickyBombUpdate.cpp:225-228: only the target id changes). Literal vectors: fixture:glaA (WorkerRespawnDelay 600 ticks).
import { describe, expect, it } from 'vitest';
import type { DamageInfo, SimEvent, SimObject } from '../../src';
import { StickyBomb } from '../../src/specialAbility';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const KILL: DamageInfo = { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 1e9, weapon: null };
const live = (g: GlaAWorld, template: string): SimObject[] => g.world.objects().filter((o) => o.template.id === template && (o.status[0]! & 1) === 0);

/** A real sticky bomb (`StickyBomb`, the booby trap's component) riding `host`; its template is given the kinds EA's transfer scans for (`mine`, `boobyTrap`) and it is neutral so the idle Rebel does not shoot the site. */
function trapOn(g: GlaAWorld, host: SimObject): { obj: SimObject; bomb: StickyBomb } {
  const obj = g.spawn('fxg.Rebel', 0, host.pos.x + 5, host.pos.y);
  (obj.template as { kinds: string[] }).kinds = [...obj.template.kinds, 'mine', 'boobyTrap', 'noCollide'];
  const bomb = new StickyBomb('trap', obj, { offsetZ: 0, geometryBasedDamageWeapon: null }, g.world);
  obj.components.push(bomb);
  bomb.init(host, null);
  return { obj, bomb };
}

describe('transferBoobyTraps with the real sticky bomb', () => {
  it('a trap on the hole rides the rebuild site once the worker starts it (holeCreated -> rebuildStarted), a trap on another building stays', () => {
    const g = glaAWorld();
    const bar = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 });
    g.world.buildComplete(bar);
    const other = g.world.create('fxg.BarracksV', 1, { x: 900, y: 900, z: 0 });
    g.world.buildComplete(other);
    g.step(5);
    g.world.damage(bar.id, KILL);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    const onHole = trapOn(g, hole);
    const onOther = trapOn(g, other);
    expect(onHole.bomb.targetObject()).toBe(hole.id);
    g.step(700);
    const started = of(g.log, 'rebuildStarted');
    expect(started).toHaveLength(1);
    const site = live(g, 'fxg.BarracksV').find((o) => o.id !== other.id)!;
    expect(site).toBeDefined();
    expect(onHole.bomb.targetObject()).toBe(site.id);
    expect(onOther.bomb.targetObject()).toBe(other.id);
  });

  it('EA moves only the target id: the moved trap is not its new host\'s producer, so the site\'s death removes it without a blast (no boobyTrapDetonated)', () => {
    const g = glaAWorld();
    const bar = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 });
    g.world.buildComplete(bar);
    g.step(5);
    g.world.damage(bar.id, KILL);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    const { obj, bomb } = trapOn(g, hole);
    g.step(700);
    const site = live(g, 'fxg.BarracksV')[0]!;
    expect(bomb.targetObject()).toBe(site.id);
    expect(obj.producer).toBe(hole.id);
    g.world.damage(site.id, KILL);
    g.step(5);
    expect(of(g.log, 'boobyTrapDetonated')).toHaveLength(0);
    expect((g.world.get(obj.id)?.status[0] ?? 1) & 1).toBe(1); // the bomb is gone with its target
  });

  it('a trap whose host dies still goes off (the unmoved path is unchanged): the hole\'s death detonates the trap that rides it', () => {
    const g = glaAWorld();
    const bar = g.world.create('fxg.BarracksV', 1, { x: 300, y: 300, z: 0 });
    g.world.buildComplete(bar);
    g.step(5);
    g.world.damage(bar.id, KILL);
    const hole = live(g, 'fxg.HoleBarracksV')[0]!;
    trapOn(g, hole);
    g.world.damage(hole.id, KILL);
    g.step(5);
    expect(of(g.log, 'boobyTrapDetonated')).toHaveLength(1);
  });
});
