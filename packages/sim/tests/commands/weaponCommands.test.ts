// fireWeapon and switchWeapon: availability, the weapon lock, and what the unit does. Spec: docs/components/weapon-commands.md
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat';
import { buttonStatus } from '../../src/commands/availability';
import { slotButton } from '../../src/commands/weapon';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

type Fired = Extract<SimEvent, { type: 'weaponFired' }>;
type Rejected = Extract<SimEvent, { type: 'commandRejected' }>;
const shots = (events: SimEvent[], by: SimObject): Fired[] => events.filter((e): e is Fired => e.type === 'weaponFired' && e.source === by.id);
const rejections = (events: SimEvent[]): Rejected[] => events.filter((e): e is Rejected => e.type === 'commandRejected');

function podField(): { w: AirWorld; tank: SimObject; dummy: SimObject } {
  const w = airWorld();
  const tank = w.create('fxb.PodTank', 1, 500, 500);
  const dummy = w.create('fxb.HeavyDummy', 2, 500, 650);
  return { w, tank, dummy };
}

describe('fireWeapon', () => {
  it('fires the named slot at an object, four rockets 5 ticks apart, and nothing else, then the lock is released and it goes on with whatever weapon it chooses', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    const events = w.run(60);
    const fired = shots(events, tank);
    expect(rejections(events)).toHaveLength(0);
    expect(fired.slice(0, 4).map((e) => e.slot)).toEqual(['secondary', 'secondary', 'secondary', 'secondary']);
    expect(fired.slice(0, 4).map((e) => e.tick - (fired[0] as Fired).tick)).toEqual([0, 5, 10, 15]);
    expect(fired.every((e) => e.target.kind === 'object' && e.target.id === dummy.id)).toBe(true);
    // the clip is spent: the lock is gone and the unit, still attacking the same target, picks among its other weapons (the pods reload for 3 s)
    expect(fired.length).toBeGreaterThan(4);
    expect(fired.slice(4).every((e) => e.slot !== 'secondary')).toBe(true);
    expect(weaponsOf(tank)!.lockState()).toBeNull();
  });

  it('while the lock holds the unit does not choose another weapon, though the primary is ready and would be picked', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    w.run(8);
    expect(weaponsOf(tank)!.lockState()).toEqual({ slot: 'secondary', kind: 'temporary' });
    expect(weaponsOf(tank)!.status('primary')).toBe('ready');
    // by the first four shots only the pods have fired
    const events = w.run(20);
    expect(shots(events, tank).every((e) => e.slot === 'secondary')).toBe(true);
  });

  it('fires at a point when given one', () => {
    const { w, tank } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', pos: { x: 500, y: 700 } });
    const fired = shots(w.run(30), tank);
    expect(fired.length).toBeGreaterThan(0);
    expect(fired.every((e) => e.slot === 'secondary' && e.target.kind === 'position')).toBe(true);
  });

  it('is refused while the weapon reloads: the button is busy until the clip is back (3 s)', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    w.run(40);
    const pods = slotButton(w.world, tank, 'fireWeapon', 'secondary')!;
    expect(buttonStatus(w.world, tank, pods).state).not.toBe('active');
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    const events = w.run(2);
    const r = rejections(events);
    expect(r).toHaveLength(1);
    expect(r[0]!.reason).toBe('busy');
    expect(r[0]!.commandType).toBe('fireWeapon');
    // after the reload it is accepted again (the unit is stopped so it does not empty the clip again by itself)
    w.world.enqueue({ type: 'stop', player: 1, objects: [tank.id] });
    w.run(100);
    expect(buttonStatus(w.world, tank, pods).state).toBe('active');
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    const again = w.run(10);
    expect(rejections(again)).toHaveLength(0);
    expect(shots(again, tank).length).toBeGreaterThan(0);
  });

  it('a weapon with no clip reload time is always available: it can be fired again at once', () => {
    const { w, tank, dummy } = podField();
    const big = slotButton(w.world, tank, 'fireWeapon', 'tertiary')!;
    expect(buttonStatus(w.world, tank, big).state).toBe('active');
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'tertiary', target: dummy.id });
    w.run(3);
    expect(buttonStatus(w.world, tank, big).state).toBe('active');
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'tertiary', target: dummy.id });
    const events = w.run(40);
    expect(rejections(events)).toHaveLength(0);
    expect(shots(events, tank).filter((e) => e.slot === 'tertiary').length).toBeGreaterThanOrEqual(2);
  });

  it('a button that needs an upgrade is refused until the object has it', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'primary', target: dummy.id });
    const refused = rejections(w.run(2));
    expect(refused).toHaveLength(1);
    expect(refused[0]!.reason).toBe('prerequisites');
    tank.upgrades.add('fxb.UpgradePods');
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'primary', target: dummy.id });
    const events = w.run(20);
    expect(rejections(events)).toHaveLength(0);
    expect(shots(events, tank).length).toBeGreaterThan(0);
  });

  it('a slot that no button of the command set names is refused (notInCommandSet), and so is a unit with no command set', () => {
    const { w, tank, dummy } = podField();
    const gatling = w.create('fxb.GatlingTank', 1, 600, 500);
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'quaternary' as never, target: dummy.id });
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [gatling.id], slot: 'primary', target: dummy.id });
    const r = rejections(w.run(2));
    expect(r.map((e) => e.reason)).toEqual(['notInCommandSet', 'notInCommandSet']);
  });

  it('a target that is gone is refused, and another player cannot order the unit', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: 999999 });
    w.world.enqueue({ type: 'fireWeapon', player: 2, objects: [tank.id], slot: 'secondary', target: dummy.id });
    const r = rejections(w.run(2));
    expect(r.map((e) => e.reason)).toEqual(['invalidTarget', 'notOwner']);
  });
});

describe('switchWeapon', () => {
  it('locks the slot for good: the unit shoots only that weapon at whatever it attacks, until it is switched back', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'switchWeapon', player: 1, objects: [tank.id], slot: 'secondary' });
    w.run(2);
    expect(weaponsOf(tank)!.lockState()).toEqual({ slot: 'secondary', kind: 'permanent' });
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: dummy.id });
    const events = w.run(100);
    const fired = shots(events, tank);
    expect(fired.length).toBeGreaterThanOrEqual(4);
    expect(fired.every((e) => e.slot === 'secondary')).toBe(true);
    // the lock survives a spent clip and any number of orders
    expect(weaponsOf(tank)!.lockState()).toEqual({ slot: 'secondary', kind: 'permanent' });
    // switching to the machine gun replaces it
    w.world.enqueue({ type: 'switchWeapon', player: 1, objects: [tank.id], slot: 'primary' });
    w.run(2);
    expect(weaponsOf(tank)!.lockState()).toEqual({ slot: 'primary', kind: 'permanent' });
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [tank.id], target: dummy.id });
    const later = shots(w.run(100), tank);
    expect(later.length).toBeGreaterThan(0);
    expect(later.every((e) => e.slot === 'primary')).toBe(true);
  });

  it('a permanent lock is not undone by a fireWeapon that finishes', () => {
    const { w, tank, dummy } = podField();
    w.world.enqueue({ type: 'switchWeapon', player: 1, objects: [tank.id], slot: 'primary' });
    w.run(2);
    w.world.enqueue({ type: 'fireWeapon', player: 1, objects: [tank.id], slot: 'secondary', target: dummy.id });
    w.run(60);
    expect(weaponsOf(tank)!.lockState()).toEqual({ slot: 'primary', kind: 'permanent' });
  });

  it('is refused for a slot with no switch button', () => {
    const { w, tank } = podField();
    w.world.enqueue({ type: 'switchWeapon', player: 1, objects: [tank.id], slot: 'tertiary' });
    const r = rejections(w.run(2));
    expect(r.map((e) => e.reason)).toEqual(['notInCommandSet']);
    expect(weaponsOf(tank)!.lockState()).toBeNull();
  });
});
