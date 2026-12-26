// `KILL_PILOT` damage and the infantry re-crew (GLA milestone WP-B; docs/components/kill-pilot.md): EA ActiveBody.cpp:389-443, PhysicsUpdate.cpp:1206-1227, ActionManager.cpp:577 over the fixture's
// `fxgb.Victim` (a 400 HP vehicle), `fxgb.Bike`, `fxgb.Bus`, and `fxgb.Rebel` (infantry). The stock (non gen.rules/5) content keeps the old behaviour: kill pilot changes nothing.
import { describe, expect, it } from 'vitest';
import type { DamageInfo, RulesetInput, SimEvent } from '../../src';
import { hasStatus } from '../../src/core/status';
import { canRecrew, isUnmanned, recrewVerdict } from '../../src/pilot/killPilot';
import { glaWorld } from '../fixtures/glaWorld';

const snipe = (source: number | null = null): DamageInfo => ({ source, sourcePlayer: null, damageType: 'killPilot', deathType: 'normal', amount: 1, weapon: null });
const types = (events: readonly SimEvent[], type: string): SimEvent[] => events.filter((e) => e.type === type);
const stock = (r: RulesetInput): RulesetInput => ({ ...r, objects: (r.objects ?? []).filter((o) => !JSON.stringify(o).includes('"fxg')) });

describe('killPilot on a vehicle', () => {
  it('the vehicle becomes unmanned, idle and NEUTRAL with its health untouched, and vehicleSniped names the sniper', () => {
    const g = glaWorld();
    const sniper = g.spawn('fxg.Sniper', 1, 100, 100);
    const tank = g.spawn('fxgb.Victim', 2, 150, 100);
    tank.slots.body!.attemptDamage(snipe(sniper.id));
    const events = g.step(1);
    expect(isUnmanned(tank)).toBe(true);
    expect(tank.owner).toBe(0);
    expect(tank.slots.body!.health).toBe(400);
    expect(tank.slots.ai!.isIdle()).toBe(true);
    expect(types(events, 'vehicleSniped')).toEqual([expect.objectContaining({ vehicle: tank.id, by: sniper.id })]);
    expect(types(events, 'ownerChanged')).toEqual([expect.objectContaining({ id: tank.id, from: 2, to: 0, reason: 'sniped' })]);
  });

  it('infantry and structures are not vehicles: nothing happens', () => {
    const g = glaWorld();
    const rebel = g.spawn('fxgb.Rebel', 2, 100, 100);
    const tunnel = g.spawn('fxgb.Tunnel', 2, 200, 100);
    rebel.slots.body!.attemptDamage(snipe());
    tunnel.slots.body!.attemptDamage(snipe());
    expect([isUnmanned(rebel), isUnmanned(tunnel), rebel.owner, tunnel.owner]).toEqual([false, false, 2, 2]);
  });

  it('a sniped transport puts its passengers out at once (TransportContain::onCapture)', () => {
    const g = glaWorld();
    const bus = g.spawn('fxgb.Bus', 2, 200, 200);
    const riders = [g.spawn('fxgb.Rebel', 2, 210, 200), g.spawn('fxgb.Rebel', 2, 212, 200)];
    for (const r of riders) bus.slots.contain!.add(r);
    bus.slots.body!.attemptDamage(snipe());
    expect(riders.map((r) => r.containedBy)).toEqual([null, null]);
    expect(isUnmanned(bus)).toBe(true);
    expect(bus.slots.contain!.used()).toBe(0);
  });

  it('a STANDING Combat Bike is evacuated (which scuttles it) and its rider killed; a MOVING one is just killed', () => {
    const g = glaWorld();
    const bike = g.spawn('fxgb.Bike', 2, 200, 200);
    const rider = g.world.get(bike.slots.rider!.rider()!)!;
    bike.slots.body!.attemptDamage(snipe());
    g.step(1);
    expect(isUnmanned(bike)).toBe(false);
    expect(bike.owner).toBe(2);
    expect(hasStatus(rider.status, 'dying')).toBe(true);
    expect(hasStatus(bike.status, 'unselectable')).toBe(true); // scuttled
    expect(hasStatus(bike.status, 'dying')).toBe(false);

    const g2 = glaWorld();
    const bike2 = g2.spawn('fxgb.Bike', 2, 200, 200);
    const rider2 = g2.world.get(bike2.slots.rider!.rider()!)!;
    g2.world.enqueue({ type: 'move', player: 2, objects: [bike2.id], to: { x: 600, y: 200 } });
    g2.step(10);
    expect(bike2.slots.locomotion!.state()).toBe('moving');
    bike2.slots.body!.attemptDamage(snipe());
    g2.step(1);
    expect(hasStatus(bike2.status, 'dying')).toBe(true);
    expect(hasStatus(rider2.status, 'destroyed') || hasStatus(rider2.status, 'dying')).toBe(true); // it dies with the bike
  });

  it('on the stock (gen.rules/4) content a kill pilot hit is the old no-op', () => {
    const g = glaWorld({ ruleset: stock });
    const tank = g.spawn('fx.Tank', 2, 100, 100);
    tank.slots.body!.attemptDamage(snipe());
    expect([isUnmanned(tank), tank.owner, tank.slots.body!.health]).toEqual([false, 2, 400]);
  });
});

describe('re-crewing an unmanned vehicle', () => {
  const sniped = () => {
    const g = glaWorld({ ruleset: (r) => ({ ...r, objects: [...(r.objects ?? []), { ...(r.objects ?? []).find((o) => o.id === 'fxgb.Rebel')!, id: 'fxgb.Picky', kinds: ['selectable', 'infantry', 'canAttack', 'rejectUnmanned'] }] }) });
    const tank = g.spawn('fxgb.Victim', 2, 200, 100);
    tank.slots.body!.attemptDamage(snipe());
    return { g, tank };
  };

  it('a Rebel that walks into the unmanned vehicle takes it: no longer unmanned, `captured`, its owner, the Rebel consumed, `recrewed`', () => {
    const { g, tank } = sniped();
    const rebel = g.spawn('fxgb.Rebel', 1, 150, 100);
    g.world.enqueue({ type: 'enter', player: 1, objects: [rebel.id], target: tank.id });
    const events = g.step(120);
    expect(types(events, 'commandRejected')).toEqual([]);
    expect(isUnmanned(tank)).toBe(false);
    expect(hasStatus(tank.status, 'captured')).toBe(true);
    expect(tank.owner).toBe(1);
    expect(hasStatus(rebel.status, 'destroyed')).toBe(true);
    expect(types(events, 'recrewed')).toEqual([expect.objectContaining({ vehicle: tank.id, by: rebel.id, owner: 1 })]);
    expect(types(events, 'ownerChanged').map((e) => (e as { reason: string }).reason)).toContain('recrew');
  });

  it('it also takes a vehicle a neutron shell emptied (unmanned, still its old owner\'s): the Rebel\'s owner gets it', () => {
    const g = glaWorld();
    const tank = g.spawn('fxgb.Victim', 2, 200, 100);
    g.world.setDisabled(tank, 'unmanned', true);
    const rebel = g.spawn('fxgb.Rebel', 1, 160, 100);
    g.world.enqueue({ type: 'enter', player: 1, objects: [rebel.id], target: tank.id });
    g.step(120);
    expect(tank.owner).toBe(1);
    expect(isUnmanned(tank)).toBe(false);
  });

  it('a manned vehicle, a structure, and an infantry of a `rejectUnmanned` kind are refused (the enter order is rejected)', () => {
    const { g, tank } = sniped();
    const manned = g.spawn('fxgb.Victim', 2, 200, 200);
    const picky = g.spawn('fxgb.Picky', 1, 150, 100);
    const rebel = g.spawn('fxgb.Rebel', 1, 150, 200);
    expect(recrewVerdict(g.world, rebel, manned)).toBe('notUnmanned');
    expect(recrewVerdict(g.world, rebel, g.spawn('fxgb.Tunnel', 2, 400, 400))).toBe('invalidTarget');
    expect(recrewVerdict(g.world, picky, tank)).toBe('invalidTarget');
    expect(canRecrew(g.world, rebel, tank)).toBe(true);
    g.world.enqueue({ type: 'enter', player: 1, objects: [rebel.id], target: manned.id });
    g.world.enqueue({ type: 'enter', player: 1, objects: [picky.id], target: tank.id });
    const events = g.step(2);
    expect(types(events, 'commandRejected')).toHaveLength(2);
    expect(isUnmanned(tank)).toBe(true);
  });

  it('on the stock content infantry may not enter an unmanned vehicle (no hash moves before integration)', () => {
    const g = glaWorld({ ruleset: stock });
    const tank = g.spawn('fx.Tank', 2, 200, 100);
    g.world.setDisabled(tank, 'unmanned', true);
    const ranger = g.spawn('fx.Ranger', 1, 150, 100);
    expect(recrewVerdict(g.world, ranger, tank)).toBe('invalidTarget');
    g.world.enqueue({ type: 'enter', player: 1, objects: [ranger.id], target: tank.id });
    expect(types(g.step(2), 'commandRejected')).toHaveLength(1);
  });
});

describe('only KILL_PILOT unmans a vehicle', () => {
  it.each(['armorPiercing', 'smallArms', 'unresistable', 'status', 'healing', 'subdualVehicle', 'killGarrisoned'])('a %s hit leaves the vehicle manned and its owner', (damageType) => {
    const g = glaWorld();
    const tank = g.spawn('fxgb.Victim', 2, 150, 100);
    tank.slots.body!.attemptDamage({ ...snipe(), damageType, amount: damageType === 'unresistable' ? 1 : 5 });
    expect([isUnmanned(tank), tank.owner]).toEqual([false, 2]);
  });

  it.each([
    ['a Rebel and an unmanned vehicle', 'fxgb.Rebel', 'fxgb.Victim', true, null],
    ['a Rebel and a manned vehicle', 'fxgb.Rebel', 'fxgb.Victim', false, 'notUnmanned'],
    ['a Rebel and an unmanned structure', 'fxgb.Rebel', 'fxgb.Tunnel', true, null],
    ['a Rebel and a manned structure', 'fxgb.Rebel', 'fxgb.Tunnel', false, 'invalidTarget'],
    ['a vehicle and an unmanned vehicle', 'fxgb.Smasher', 'fxgb.Victim', true, 'invalidTarget'],
    ['a Kell and an unmanned vehicle', 'fxgb.Kell', 'fxgb.Victim', true, null],
  ] as const)('recrewVerdict: %s', (_name, actor, target, unmanned, want) => {
    const g = glaWorld();
    const a = g.spawn(actor, 1, 100, 100);
    const t = g.spawn(target, 2, 200, 100);
    if (unmanned) g.world.setDisabled(t, 'unmanned', true);
    expect(recrewVerdict(g.world, a, t)).toBe(want);
  });

  it('a dead target or a contained actor cannot re-crew', () => {
    const g = glaWorld();
    const a = g.spawn('fxgb.Rebel', 1, 100, 100);
    const t = g.spawn('fxgb.Victim', 2, 200, 100);
    g.world.setDisabled(t, 'unmanned', true);
    const bus = g.spawn('fxgb.Bus', 1, 100, 110);
    bus.slots.contain!.add(a);
    expect(recrewVerdict(g.world, a, t)).toBe('invalidTarget');
    const b = g.spawn('fxgb.Rebel', 1, 100, 120);
    t.slots.body!.kill(null);
    expect(recrewVerdict(g.world, b, t)).toBe('invalidTarget');
  });
});
