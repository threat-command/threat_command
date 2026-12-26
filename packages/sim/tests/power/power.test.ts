// Power and radar (WP-A; plan 3.1, 6.8; docs/components/power.md, radar.md, overcharge.md). Values by hand from the fixture:
// PlantOC makes 10 power with a +5 bonus, 600 HP, rods extend in 2000 ms = 60 ticks, overcharge drains 3 percent of max health per
// second (0.6 HP a tick) and shuts off below 50 percent (300 HP); the China command center's radar dish extends in 1000 ms = 30 ticks.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { hasCondition } from '../../src';
import { overchargeOf } from '../../src/power';
import { aWorld, baseARuleset } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const at = (a: AWorld, template: string, x = 300, y = 300, owner = 1): SimObject => a.world.create(template, owner, { x, y, z: 0 }, 0);
const energy = (a: AWorld) => [a.world.players[1]?.energyProduction, a.world.players[1]?.energyConsumption];

describe('control rods (upgrade.powerPlant and powerPlant)', () => {
  it('adds the plant\'s bonus to the owner and shows the rods extending for 60 ticks, then extended', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    expect(energy(a)).toEqual([10, 0]);
    a.world.giveObjectUpgrade(plant, 'fx.UpgradeControlRods');
    expect(energy(a)).toEqual([15, 0]);
    expect(hasCondition(plant.conditions, 'powerPlantUpgrading')).toBe(true);
    a.step(59);
    expect(hasCondition(plant.conditions, 'powerPlantUpgrading')).toBe(true);
    expect(hasCondition(plant.conditions, 'powerPlantUpgraded')).toBe(false);
    a.step(1); // tick 60
    expect(hasCondition(plant.conditions, 'powerPlantUpgrading')).toBe(false);
    expect(hasCondition(plant.conditions, 'powerPlantUpgraded')).toBe(true);
  });

  it('researched at the plant: 500 money, 300 ticks, then +5 power', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [plant.id], upgrade: 'fx.UpgradeControlRods' });
    a.step(299);
    expect(energy(a)).toEqual([10, 0]);
    a.step(1);
    expect(energy(a)).toEqual([15, 0]);
    expect(a.world.players[1]?.money).toBe(10000 - 500);
  });

  it('the bonus goes with the plant when it is destroyed (no leaked power)', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.world.giveObjectUpgrade(plant, 'fx.UpgradeControlRods');
    a.world.destroy(plant.id);
    expect(energy(a)).toEqual([0, 0]);
  });

  it('a plant that dies by damage loses template power and bonus alike', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.world.giveObjectUpgrade(plant, 'fx.UpgradeControlRods');
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [plant.id] });
    a.step(1);
    expect(energy(a)).toEqual([0, 0]);
  });
});

describe('overcharge', () => {
  it('toggleOvercharge adds the bonus, extends the rods and drains 0.6 HP a tick from the next tick on', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.step(1); // the module has run once and sleeps, as in play
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
    a.step(1);
    expect(energy(a)).toEqual([15, 0]);
    expect(hasCondition(plant.conditions, 'powerPlantUpgrading')).toBe(true);
    expect(plant.slots.body?.health).toBe(600); // the first drain is the next tick
    a.step(100);
    expect(plant.slots.body?.health).toBeCloseTo(600 - 100 * 0.6, 6);
  });

  it('turns itself off below 50 percent of max health: the bonus and the rods go, the draining stops', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.step(1);
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] }); // runs at tick 2, the first drain is tick 3
    let offAt = 0;
    for (let i = 0; i < 700 && offAt === 0; i++) {
      a.step(1);
      if (!overchargeOf(plant)!.active) offAt = a.world.tick;
    }
    // (600 - 300) / 0.6 = 500 drains reach 300 exactly, the 501st goes under: tick 2 + 501 = 503; float rounding may bring it to the 500th (502)
    expect(offAt).toBeGreaterThanOrEqual(502);
    expect(offAt).toBeLessThanOrEqual(503);
    expect(energy(a)).toEqual([10, 0]);
    expect(hasCondition(plant.conditions, 'powerPlantUpgrading')).toBe(false);
    const hp = plant.slots.body!.health;
    expect(hp).toBeLessThan(300);
    expect(hp).toBeGreaterThan(299);
    a.step(50);
    expect(plant.slots.body!.health).toBe(hp);
  });

  it('toggling again switches it off, removing the bonus', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    for (const expected of [15, 10, 15]) {
      a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
      a.step(1);
      expect(energy(a)[0]).toBe(expected);
    }
  });

  it('overcharge and control rods stack, and destroying the plant releases both', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    a.world.giveObjectUpgrade(plant, 'fx.UpgradeControlRods');
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
    a.step(1);
    expect(energy(a)).toEqual([20, 0]);
    a.world.destroy(plant.id);
    expect(energy(a)).toEqual([0, 0]);
  });

  it('overcharge relieves a brown-out: 15 against 12 is sufficient', () => {
    const a = aWorld();
    const plant = at(a, 'fx.PlantOC');
    for (const t of ['fx.WarFactory', 'fx.WarFactory', 'fx.SupplyCenter', 'fx.SupplyCenter']) at(a, t, 600, 300); // -4
    at(a, 'fx.Patriot', 800, 300);
    at(a, 'fx.Patriot', 900, 300);
    at(a, 'fx.Patriot', 1000, 300); // -9: 13 against 10
    expect(a.world.players[1]?.brownOut).toBe(true);
    a.world.enqueue({ type: 'toggleOvercharge', player: 1, objects: [plant.id] });
    a.step(1);
    expect(a.world.players[1]?.brownOut).toBe(false);
  });
});

describe('radar', () => {
  it('a radar upgrade counts a radar for the player; the dish extends for 30 ticks after it completes', () => {
    const a = aWorld();
    const cc = at(a, 'fx.ChinaCommandCenter');
    at(a, 'fx.ChinaPowerPlant', 600, 300);
    expect(a.world.services.economy.hasRadar(1)).toBe(false);
    a.world.enqueue({ type: 'upgrade', player: 1, objects: [cc.id], upgrade: 'fx.UpgradeRadar' });
    a.step(600);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
    expect(a.ofType('radarChanged').map((e) => [e.tick, e.hasRadar])).toEqual([[600, true]]);
    expect(hasCondition(cc.conditions, 'radarExtending')).toBe(true);
    a.step(30); // tick 630: the extend time has not passed yet (EA: frame > done frame)
    expect(hasCondition(cc.conditions, 'radarExtending')).toBe(true);
    a.step(1);
    expect(hasCondition(cc.conditions, 'radarExtending')).toBe(false);
    expect(hasCondition(cc.conditions, 'radarUpgraded')).toBe(true);
  });

  const withRadar = (a: AWorld) => {
    const cc = at(a, 'fx.ChinaCommandCenter');
    const plant = at(a, 'fx.ChinaPowerPlant', 600, 300);
    at(a, 'fx.WarFactory', 800, 300); // -1
    a.world.giveObjectUpgrade(cc, 'fx.UpgradeRadar');
    return { cc, plant };
  };

  it('radar goes off with a brown-out and comes back with power (mutation 11)', () => {
    const a = aWorld();
    const { plant } = withRadar(a);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [plant.id] });
    a.step(1);
    expect(a.world.players[1]?.brownOut).toBe(true);
    expect(a.world.services.economy.hasRadar(1)).toBe(false);
    expect(a.ofType('radarChanged').map((e) => e.hasRadar)).toEqual([true, false]);
    const fresh = a.world.create('fx.ChinaPowerPlant', 1, { x: 1000, y: 300, z: 0 }, 0, { underConstruction: true });
    expect(a.world.services.economy.hasRadar(1)).toBe(false); // under construction: no power yet
    a.world.enqueue({ type: 'debug.complete', player: 1, objects: [fresh.id] });
    a.step(1);
    expect(a.world.players[1]?.brownOut).toBe(false);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
  });

  it('a disable-proof radar keeps working through a brown-out', () => {
    const ruleset = baseARuleset();
    const objects = (ruleset.objects ?? []).map((o) =>
      o.id === 'fx.ChinaCommandCenter'
        ? { ...o, components: (o.components ?? []).map((c) => (c.type === 'upgrade.radar' ? { ...c, config: { ...c.config as object, disableProof: true } } : c)) }
        : o);
    const a = aWorld({ ruleset: { ...ruleset, objects } });
    const { plant } = withRadar(a);
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [plant.id] });
    a.step(1);
    expect(a.world.players[1]?.brownOut).toBe(true);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
  });

  it('destroying the building that provides the radar takes the radar away', () => {
    const a = aWorld();
    const { cc } = withRadar(a);
    expect(a.world.players[1]?.radarCount).toBe(1);
    a.world.destroy(cc.id);
    expect(a.world.players[1]?.radarCount).toBe(0);
    expect(a.world.services.economy.hasRadar(1)).toBe(false);
  });

  it('two radar buildings count twice, one loss leaves the radar on', () => {
    const a = aWorld();
    const { cc } = withRadar(a);
    const second = at(a, 'fx.ChinaCommandCenter', 1200, 300);
    a.world.giveObjectUpgrade(second, 'fx.UpgradeRadar');
    expect(a.world.players[1]?.radarCount).toBe(2);
    a.world.destroy(cc.id);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
  });
});
