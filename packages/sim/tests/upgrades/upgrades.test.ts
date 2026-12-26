// The upgrade modules (WP-A; plan 3.6, 6.9; docs/components/upgrades.md). Each type's effect is read from the real component it
// touches (body, weapons, experience, locomotion); where the owner is another package (the OCL runtime, the container) the call
// it makes is observed. Values by hand from the fixture.
import { describe, expect, it } from 'vitest';
import type { ContainSlot, SimObject } from '../../src';
import { hasCondition } from '../../src';
import type { CombatBodySlot, CombatWeaponsSlot } from '../../src/combat/slots';
import { subObjectVisibility } from '../../src/upgrades';
import { aWorld, baseARuleset } from '../fixtures/baseA';
import type { AWorld } from '../fixtures/baseA';

const at = (a: AWorld, template: string, x = 300, y = 300, owner = 1): SimObject => a.world.create(template, owner, { x, y, z: 0 }, 0);
const give = (a: AWorld, obj: SimObject, upgrade: string): void => a.world.giveObjectUpgrade(obj, upgrade);
const body = (o: SimObject): CombatBodySlot => o.slots.body as CombatBodySlot;
const weapons = (o: SimObject): CombatWeaponsSlot => o.slots.weapons as CombatWeaponsSlot;

describe('the simple module types', () => {
  it('armorSet: a player upgrade flips the body to the playerUpgrade armour set (100 percent to 50 percent of armour piercing)', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(body(tank).armorAdjust('armorPiercing', 100)).toBe(100);
    a.world.services.economy.addPlayerUpgrade(1, 'fx.UpgArmor');
    expect(body(tank).armorAdjust('armorPiercing', 100)).toBe(50);
    expect(body(at(a, 'fx.UpgTank', 500, 300, 2)).armorAdjust('armorPiercing', 100)).toBe(100); // another player's tank is untouched
  });

  it('weaponSet: the playerUpgrade weapon set replaces the primary weapon', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(weapons(tank).def('primary')?.id).toBe('fx.TankGun');
    give(a, tank, 'fx.UpgWeapon');
    expect(weapons(tank).def('primary')?.id).toBe('fx.TankGun2');
  });

  it('weaponBonus: adds the playerUpgrade bonus condition', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(weapons(tank).bonusConditions()).not.toContain('playerUpgrade');
    give(a, tank, 'fx.UpgBonus');
    expect(weapons(tank).bonusConditions()).toContain('playerUpgrade');
  });

  it('maxHealth: raises the maximum by 100 and, with addCurrent, the current health by the same', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    body(tank).changeHealth(-100);
    expect([body(tank).health, body(tank).maxHealth]).toEqual([300, 400]);
    give(a, tank, 'fx.UpgHealth');
    expect([body(tank).health, body(tank).maxHealth]).toEqual([400, 500]);
  });

  it('experienceScalar: adds to the experience scalar', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(tank.slots.experience?.scalar).toBe(1);
    give(a, tank, 'fx.UpgXp');
    expect(tank.slots.experience?.scalar).toBe(2);
  });

  it('locomotorSet: selects the upgraded locomotor set, and the tank then covers more ground', () => {
    const run = (upgrade: boolean): { calls: string[]; x: number } => {
      const a = aWorld();
      const tank = at(a, 'fx.UpgTank', 100, 300);
      const loco = tank.slots.locomotion!;
      const calls: string[] = [];
      const original = loco.useSet.bind(loco);
      loco.useSet = (name: string) => (calls.push(name), original(name));
      if (upgrade) give(a, tank, 'fx.UpgLoco');
      a.world.enqueue({ type: 'move', player: 1, objects: [tank.id], to: { x: 1000, y: 300 } });
      a.step(40);
      return { calls, x: tank.pos.x };
    };
    const slow = run(false);
    const fast = run(true);
    expect(slow.calls).toEqual([]);
    expect(fast.calls).toEqual(['normalUpgraded']);
    expect(fast.x - 100).toBeGreaterThan((slow.x - 100) * 1.4);
  });

  it('commandSet: switches to the new set, or the alternate one when the alternate trigger is owned', () => {
    const a = aWorld();
    const plain = at(a, 'fx.UpgTank');
    expect(plain.commandSet).toBe('fx.UpgTankSet');
    give(a, plain, 'fx.UpgCmd');
    expect(plain.commandSet).toBe('fx.UpgTankSet2');
    const alt = at(a, 'fx.UpgTank', 500, 300);
    give(a, alt, 'fx.UpgCmdAlt');
    expect(alt.commandSet).toBe('fx.UpgTankSet'); // the alternate trigger alone changes nothing
    give(a, alt, 'fx.UpgCmd');
    expect(alt.commandSet).toBe('fx.UpgTankSetAlt');
  });

  it('modelCondition: sets the named model-condition bit', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(hasCondition(tank.conditions, 'night')).toBe(false);
    give(a, tank, 'fx.UpgCond');
    expect(hasCondition(tank.conditions, 'night')).toBe(true);
  });

  it('subObjects: records the parts to show and hide, in the hash, for the client\'s visual state', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    const other = aWorld();
    const twin = at(other, 'fx.UpgTank');
    expect([...subObjectVisibility(tank)]).toEqual([]);
    give(a, tank, 'fx.UpgSub');
    expect([...subObjectVisibility(tank)].sort()).toEqual([['GUN01', false], ['GUN02', true]]);
    expect(subObjectVisibility(twin).size).toBe(0);
    expect(a.world.hash()).not.toBe(other.world.hash());
  });

  it('unpausePower: remembers the unpaused special power (hashed)', () => {
    const a = aWorld();
    const b = aWorld();
    const tank = at(a, 'fx.UpgTank');
    at(b, 'fx.UpgTank');
    give(a, tank, 'fx.UpgPower');
    a.step(1);
    b.step(1);
    expect(a.world.hash()).not.toBe(b.world.hash());
  });

  it('grantScience: the owner gets the science', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    expect(a.world.players[1]?.sciences.has('fx.SCIENCE_Rank3')).toBe(false);
    give(a, tank, 'fx.UpgScience');
    expect(a.world.players[1]?.sciences.has('fx.SCIENCE_Rank3')).toBe(true);
    a.step(1);
    expect(a.ofType('scienceGranted').map((e) => e.science)).toEqual(['fx.SCIENCE_Rank3']);
  });

  it('spawn: runs the creation list at the object', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    give(a, tank, 'fx.UpgSpawn');
    a.step(1);
    expect(a.ofType('oclRequested').map((e) => [e.source, e.ocl])).toEqual([[tank.id, 'fx.OclReplacement']]);
  });

  it('passengersFire: lets the container\'s passengers fire', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    const calls: boolean[] = [];
    tank.slots.contain = { passengersAllowedToFire: () => false, setPassengersAllowedToFire: (on: boolean) => void calls.push(on) } as unknown as ContainSlot;
    give(a, tank, 'fx.UpgFire');
    expect(calls).toEqual([true]);
  });
});

describe('the mux in play', () => {
  it('a module fires once, however often the trigger is granted again', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    give(a, tank, 'fx.UpgHealth');
    give(a, tank, 'fx.UpgHealth');
    a.world.updateUpgradeModules(tank);
    expect(body(tank).maxHealth).toBe(500);
  });

  it('requiresAllTriggers waits for every trigger, and removesUpgrades takes the named upgrade off before the effect (the removed module can fire again)', () => {
    const a = aWorld();
    const tank = at(a, 'fx.UpgTank');
    give(a, tank, 'fx.UpgSpawn');
    a.step(1);
    give(a, tank, 'fx.UpgBothA');
    expect(hasCondition(tank.conditions, 'snow')).toBe(false);
    give(a, tank, 'fx.UpgBothB');
    expect(hasCondition(tank.conditions, 'snow')).toBe(true);
    expect(tank.upgrades.has('fx.UpgSpawn')).toBe(false);
    give(a, tank, 'fx.UpgSpawn'); // bought again: its module was reset by the removal
    a.step(1);
    expect(a.ofType('oclRequested')).toHaveLength(2);
  });

  it('a module whose conflicting upgrade is owned does not fire (mutation 10): the second Overlord rider is not spawned', () => {
    const a = aWorld();
    const host = at(a, 'fx.Host');
    give(a, host, 'fx.UpgRiderGatling');
    give(a, host, 'fx.UpgRiderBunker');
    a.step(1);
    expect(a.ofType('oclRequested')).toHaveLength(1);
    const other = at(a, 'fx.Host', 700, 300);
    give(a, other, 'fx.UpgRiderBunker');
    give(a, other, 'fx.UpgRiderGatling');
    a.step(1);
    expect(a.ofType('oclRequested')).toHaveLength(2); // the bunker rider first, the gatling one refused
  });

  it('nothing fires while the object is under construction; completion runs the mux', () => {
    const a = aWorld();
    const tank = a.world.create('fx.UpgTank', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    give(a, tank, 'fx.UpgHealth');
    expect(body(tank).maxHealth).toBe(400);
    a.world.completeConstruction(tank, null);
    expect(body(tank).maxHealth).toBe(500);
  });

  it('the executed flag is part of the hash', () => {
    const a = aWorld();
    const b = aWorld();
    const ta = at(a, 'fx.UpgTank');
    const tb = at(b, 'fx.UpgTank');
    expect(a.world.hash()).toBe(b.world.hash());
    tb.upgrades.add('fx.UpgBonus'); // owned but never run
    ta.upgrades.add('fx.UpgBonus');
    a.world.updateUpgradeModules(ta);
    expect(a.world.hash()).not.toBe(b.world.hash());
  });
});

describe('onCreate.grantUpgrade (the USA command center and its radar)', () => {
  it('grants its upgrade when created complete: the radar is counted at once', () => {
    const a = aWorld();
    const cc = at(a, 'fx.CommandCenter');
    expect(cc.upgrades.has('fx.UpgradeRadar')).toBe(true);
    expect(a.world.players[1]?.radarCount).toBe(1);
    expect(a.world.services.economy.hasRadar(1)).toBe(true);
    const china = at(a, 'fx.ChinaCommandCenter', 600, 300);
    expect(china.upgrades.has('fx.UpgradeRadar')).toBe(false);
  });

  it('is exempt while under construction and grants on completion', () => {
    const a = aWorld();
    const cc = a.world.create('fx.CommandCenter', 1, { x: 300, y: 300, z: 0 }, 0, { underConstruction: true });
    expect(cc.upgrades.has('fx.UpgradeRadar')).toBe(false);
    expect(a.world.players[1]?.radarCount).toBe(0);
    a.world.completeConstruction(cc, null);
    expect(cc.upgrades.has('fx.UpgradeRadar')).toBe(true);
    expect(a.world.players[1]?.radarCount).toBe(1);
  });

  it('a player-type upgrade goes to the player', () => {
    const ruleset = baseARuleset();
    const objects = (ruleset.objects ?? []).map((o) =>
      o.id === 'fx.ChinaCommandCenter' ? { ...o, components: [...(o.components ?? []), { key: 'g2', type: 'onCreate.grantUpgrade', config: { upgradeToGrant: 'fx.UpgArmor', exemptStatus: [] } }] } : o);
    const a = aWorld({ ruleset: { ...ruleset, objects } });
    const cc = a.world.create('fx.ChinaCommandCenter', 1, { x: 300, y: 300, z: 0 }, 0);
    expect(a.world.players[1]?.upgrades.has('fx.UpgArmor')).toBe(false); // exemptStatus empty: not on create
    a.world.buildComplete(cc);
    expect(a.world.players[1]?.upgrades.has('fx.UpgArmor')).toBe(true);
  });
});

describe('death.removeUpgrade (the Overlord\'s rider)', () => {
  it('takes the upgrade off the producer when the rider dies, so it can be bought again', () => {
    const a = aWorld();
    const host = at(a, 'fx.Host');
    give(a, host, 'fx.UpgRiderGatling');
    a.step(1);
    expect(a.ofType('oclRequested')).toHaveLength(1);
    const rider = a.world.create('fx.Rider', 1, { x: 300, y: 300, z: 0 }, 0, { producer: host.id });
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [rider.id] });
    a.step(1);
    expect(host.upgrades.has('fx.UpgRiderGatling')).toBe(false);
    give(a, host, 'fx.UpgRiderGatling');
    a.step(1);
    expect(a.ofType('oclRequested')).toHaveLength(2);
  });

  it('does nothing for a rider with no producer, or whose producer does not own the upgrade', () => {
    const a = aWorld();
    const host = at(a, 'fx.Host');
    const orphan = a.world.create('fx.Rider', 1, { x: 300, y: 300, z: 0 }, 0);
    const rider = a.world.create('fx.Rider', 1, { x: 400, y: 300, z: 0 }, 0, { producer: host.id });
    a.world.enqueue({ type: 'debug.kill', player: 1, objects: [orphan.id, rider.id] });
    expect(() => a.step(1)).not.toThrow();
    expect(host.upgrades.size).toBe(0);
  });
});

describe('unconverted (v1) configs', () => {
  const inertRuleset = () => {
    const ruleset = baseARuleset();
    const empty = (o: NonNullable<typeof ruleset.objects>[number]) => ({
      ...o,
      components: (o.components ?? []).map((c) => (c.type.startsWith('upgrade.') || c.type === 'production' || c.type.startsWith('productionExit.') || c.type.startsWith('onCreate.grant') || c.type === 'death.removeUpgrade' || c.type === 'powerPlant' || c.type === 'overcharge' || c.type === 'radar' ? { ...c, config: {} } : c)),
    });
    return { ...ruleset, objects: (ruleset.objects ?? []).map(empty) };
  };

  it('an upgrade module with an empty config stays inert: it neither fires at creation nor takes a trigger', () => {
    const a = aWorld({ ruleset: inertRuleset() });
    const tank = at(a, 'fx.UpgTank');
    give(a, tank, 'fx.UpgHealth');
    a.world.updateUpgradeModules(tank);
    expect(body(tank).maxHealth).toBe(400);
    expect(tank.components.every((c) => c.upgrade === undefined)).toBe(true);
  });

  it('production, exits, grantUpgrade and the power modules with an empty config leave no slot and no effect', () => {
    const a = aWorld({ ruleset: inertRuleset() });
    const cc = at(a, 'fx.CommandCenter');
    const plant = at(a, 'fx.PlantOC', 600, 300);
    expect(cc.slots.production).toBeUndefined();
    expect(cc.slots.exit).toBeUndefined();
    expect(cc.upgrades.size).toBe(0);
    expect(plant.components.some((c) => c.type === 'overcharge' && 'toggle' in c)).toBe(false);
  });
});
