// `upgrade.replaceObject` (EA ReplaceObjectUpgrade.cpp:67-110) and the fake building's Detonate button. Literal vectors: fixture:glaA fxg.FakeBarracksA (125 credits, 300 hit points) becomes
// fxg.RealBarracksA (700) when `fxg.UpgradeBecomeRealA` completes (1 s); the Detonate button fires fxg.SuicideGun (500 damage, radius 80) at the fake's own spot.
import { describe, expect, it } from 'vitest';
import type { RulesetInput, SimEvent, SimObject } from '../../src';
import { glaAWorld } from '../fixtures/glaAWorld';
import type { GlaAWorld } from '../fixtures/glaAWorld';

const of = <T extends SimEvent['type']>(log: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] => log.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const live = (g: GlaAWorld, template: string, owner?: number): SimObject[] => g.world.objects().filter((o) => o.template.id === template && ((o.status[0] ?? 0) & 1) === 0 && (owner === undefined || o.owner === owner));

function fake(yaw = 0) {
  const g = glaAWorld();
  const f = g.spawn('fxg.FakeBarracksA', 1, 400, 400, yaw);
  g.step(3);
  return { g, f };
}
const becomeReal = (g: GlaAWorld, f: SimObject): void => g.world.enqueue({ type: 'upgrade', player: 1, objects: [f.id], upgrade: 'fxg.UpgradeBecomeRealA' });

describe('upgrade.replaceObject: the fake becomes real', () => {
  it('a fake costs 125 credits (the object of the build button)', () => {
    const g = glaAWorld({ money: 1000 });
    expect(g.world.content.template('fxg.FakeBarracksA')!.cost.money).toBe(125);
    const w = g.spawn('fxg.WorkerA', 1, 300, 400);
    g.world.enqueue({ type: 'build', player: 1, objects: [w.id], template: 'fxg.FakeBarracksA', pos: { x: 380, y: 400 }, yaw: 0 });
    g.step(2);
    expect(g.world.players[1]!.money).toBe(875);
  });

  it('the upgrade replaces it with the real template at the same place, heading and owner (and is `exists` for the real one only)', () => {
    const { g, f } = fake(0.7);
    becomeReal(g, f);
    g.step(120);
    expect(live(g, 'fxg.FakeBarracksA')).toHaveLength(0);
    const real = live(g, 'fxg.RealBarracksA', 1);
    expect(real).toHaveLength(1);
    expect([real[0]!.pos.x, real[0]!.pos.y, real[0]!.yaw]).toEqual([400, 400, 0.7]);
    expect(real[0]!.id).not.toBe(f.id);
  });

  it('the replacement is a NEW, finished object at full health (EA creates it: 700, whatever the fake had left - the plan\'s "same health ratio" is not in the source)', () => {
    const { g, f } = fake();
    f.slots.body!.changeHealth(-200);
    becomeReal(g, f);
    g.step(120);
    const real = live(g, 'fxg.RealBarracksA')[0]!;
    expect(real.slots.body!.health).toBe(700);
    expect(real.constructionPercent).toBe(-1);
    expect(real.status[0]! & (1 << 3)).toBe(0); // not underConstruction
    expect(of(g.log, 'objectCreated').filter((e) => e.template === 'fxg.RealBarracksA')).toHaveLength(1);
  });

  it('the fake is destroyed, not killed: no death event, no hole, no death modules', () => {
    const { g, f } = fake();
    becomeReal(g, f);
    g.step(120);
    expect(of(g.log, 'objectDied').filter((e) => e.victim === f.id)).toHaveLength(0);
    expect(of(g.log, 'objectDestroyed').filter((e) => e.id === f.id)).toHaveLength(1);
    expect(of(g.log, 'holeCreated')).toHaveLength(0);
  });

  it('it happens once: the upgrade is not applied again, and only the right upgrade does it', () => {
    const { g, f } = fake();
    g.world.giveObjectUpgrade(f, 'fx.UpgradeRadar'); // some other upgrade: nothing
    g.step(3);
    expect(live(g, 'fxg.FakeBarracksA')).toHaveLength(1);
    g.world.giveObjectUpgrade(f, 'fxg.UpgradeBecomeRealA');
    g.step(3);
    g.world.giveObjectUpgrade(f, 'fxg.UpgradeBecomeRealA');
    g.step(3);
    expect(live(g, 'fxg.RealBarracksA')).toHaveLength(1);
  });

  it('`debug.setUpgrade` does it too; the new owner after a capture is the real one\'s owner', () => {
    const { g, f } = fake();
    g.world.changeOwner(f, 2, 'capture');
    g.world.enqueue({ type: 'debug.setUpgrade', player: 1, objects: [f.id], upgrade: 'fxg.UpgradeBecomeRealA', on: true });
    g.step(3);
    expect(live(g, 'fxg.RealBarracksA', 2)).toHaveLength(1);
    expect(live(g, 'fxg.RealBarracksA', 1)).toHaveLength(0);
  });

  it('a replacement template the content lacks leaves the fake as it is (EA asserts and returns)', () => {
    const g = glaAWorld({
      ruleset: (r: RulesetInput) => ({ ...r, objects: r.objects?.map((o) => o.id !== 'fxg.FakeBarracksA' ? o : { ...o, components: o.components?.map((c) => c.type === 'upgrade.replaceObject' ? { ...c, config: { ...(c.config as object), replaceObject: 'fxg.Nowhere' } } : c) }) }),
    });
    const f = g.spawn('fxg.FakeBarracksA', 1, 400, 400);
    g.step(3);
    expect(() => { g.world.giveObjectUpgrade(f, 'fxg.UpgradeBecomeRealA'); g.step(3); }).not.toThrow();
    expect(live(g, 'fxg.FakeBarracksA')).toHaveLength(1);
  });

  it('the executed flag is hashed: a fake that has not been upgraded and a real world hash differently', () => {
    const a = fake();
    const b = fake();
    expect(a.g.world.hash()).toBe(b.g.world.hash());
    becomeReal(a.g, a.f);
    a.g.step(120);
    b.g.step(120);
    expect(a.g.world.hash()).not.toBe(b.g.world.hash());
  });
});

describe('the fake building\'s Detonate button (`fireWeapon` of the suicide weapon)', () => {
  it('fires fxg.SuicideGun at its own spot and hurts the enemy next to it (500 damage, radius 80)', () => {
    const { g, f } = fake();
    const tank = g.spawn('fx.Tank', 2, 440, 400);
    g.world.enqueue({ type: 'fireWeapon', player: 1, objects: [f.id], slot: 'primary' });
    g.step(40);
    expect(of(g.log, 'weaponFired').some((e) => e.source === f.id && e.weapon === 'fxg.SuicideGun')).toBe(true);
    expect(tank.slots.body!.health).toBeLessThanOrEqual(0);
  });

  it('is refused for a unit the button does not belong to (not in its command set)', () => {
    const { g } = fake();
    const t = g.spawn('fx.Tank', 1, 600, 600);
    g.world.enqueue({ type: 'fireWeapon', player: 1, objects: [t.id], slot: 'primary' });
    g.step(2);
    expect(of(g.log, 'commandRejected').some((e) => e.commandType === 'fireWeapon' && e.reason === 'notInCommandSet')).toBe(true);
  });
});
