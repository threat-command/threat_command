// The effect objects of the powers: the EMP pulse (EA EMPUpdate.cpp), the leaflet drop (LeafletDropBehavior.cpp), Frenzy (WeaponBonusUpdate.cpp). Docs: docs/components/emp.md,
// leaflet-drop.md, weapon-bonus-update.md. Data in tests/fixtures/m6bA.ts: the pulse lives 500 ms = 15 ticks, disables at StartFadeTime 300 ms = 9 ticks, for DisabledDuration 5000 ms =
// 150 ticks, in radius 60; the leaflet disables for 20,000 ms = 600 ticks in radius 110; Frenzy gives frenzyOne for 10,000 ms = 300 ticks within 200.
import { describe, expect, it } from 'vitest';
import { disabledMask } from '@threat-command/packs/sim';
import type { SimObject } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

const EMP = disabledMask(['emp']);
const isEmp = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & EMP) !== 0;

describe('emp (the EMP pulse)', () => {
  function pulse() {
    const w = m6bAWorld();
    const mine = w.spawn('fxa.Truck', 1, 1030, 1000); // an ally's vehicle: DoesNotAffect ALLIES
    const enemyTruck = w.spawn('fxa.Truck', 2, 1000, 1030);
    const farTruck = w.spawn('fxa.Truck', 2, 1200, 1000);
    const enemyInfantry = w.spawn('fxa.Ranger', 2, 1000, 1020); // not a vehicle or a structure
    const enemyFactory = w.spawn('fxa.Factory', 2, 1040, 1000); // a faction structure
    const enemyLamp = w.spawn('fxa.Lamp', 2, 1000, 1040); // not
    const ownFactory = w.spawn('fxa.Factory', 1, 960, 1000); // DoesNotAffectMyOwnBuildings
    const T0 = w.world.tick;
    const p = w.world.create('fxa.EmpPulse', 1, { x: 1000, y: 1000, z: 0 }, 0);
    w.world.buildComplete(p);
    return { w, mine, enemyTruck, farTruck, enemyInfantry, enemyFactory, enemyLamp, ownFactory, p, T0 };
  }

  it('disables vehicles and faction structures in range at its StartFadeTime (9 ticks), for 150 ticks, and spares the rest', () => {
    const { w, mine, enemyTruck, farTruck, enemyInfantry, enemyFactory, enemyLamp, ownFactory, p, T0 } = pulse();
    w.step(8);
    expect(isEmp(w.world.get(enemyTruck.id)!)).toBe(false); // not yet: it goes off in the update of T0 + 9
    w.step(1);
    expect(w.world.tick).toBe(T0 + 9);
    const at = (o: SimObject): boolean => isEmp(w.world.get(o.id)!);
    expect(at(enemyTruck)).toBe(true);
    expect(at(enemyFactory)).toBe(true);
    expect(at(mine)).toBe(false); // an ally's vehicle (DoesNotAffect ALLIES)
    expect(at(farTruck)).toBe(false); // 200 away, radius 60
    expect(at(enemyInfantry)).toBe(false); // neither a vehicle nor a structure
    expect(at(enemyLamp)).toBe(false); // a structure that is not a faction structure
    expect(at(ownFactory)).toBe(false); // DoesNotAffectMyOwnBuildings
    // 150 ticks from the tick it went off (T0 + 9): enabled again in T0 + 159
    w.step(149 - 1);
    expect(w.world.tick).toBe(T0 + 9 + 148);
    expect(at(enemyTruck)).toBe(true);
    w.step(1); // the end of tick T0 + 158 clears it so that the updates of T0 + 159 run enabled
    expect(w.world.tick).toBe(T0 + 158);
    expect(at(enemyTruck)).toBe(false);
    expect(at(enemyFactory)).toBe(false);
    // and the pulse itself is gone after its 15 ticks
    expect(w.world.get(p.id)).toBeUndefined();
  });

  it('a disabled enemy truck does not move on the order that follows', () => {
    const { w, enemyTruck } = pulse();
    w.step(10);
    const x0 = w.world.get(enemyTruck.id)!.pos.x;
    w.world.enqueue({ type: 'move', player: 2, objects: [enemyTruck.id], to: { x: 1500, y: 1030 } });
    w.step(30);
    expect(w.world.get(enemyTruck.id)!.pos.x).toBe(x0);
  });

  it('an aircraft in the sky within range is destroyed, unless it is EMP hardened', () => {
    const w = m6bAWorld({
      extend: (r) => ({
        ...r,
        objects: [
          ...(r.objects ?? []),
          { id: 'fxa.Plane', kinds: ['aircraft', 'vehicle'], geometry: { shape: 'cylinder', majorRadius: 10, minorRadius: 10, height: 6 }, armorSets: [{ key: '', conditions: [], armor: 'fx.BaseArmor' }], components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }, { key: 'die', type: 'death.destroy', config: {} }] },
          { id: 'fxa.HardPlane', kinds: ['aircraft', 'vehicle', 'empHardened'], geometry: { shape: 'cylinder', majorRadius: 10, minorRadius: 10, height: 6 }, armorSets: [{ key: '', conditions: [], armor: 'fx.BaseArmor' }], components: [{ key: 'body', type: 'body.active', config: { maxHealth: 100, initialHealth: 100, subdualDamageCap: 0, subdualHealRateMs: 0, subdualHealAmount: 0 } }, { key: 'die', type: 'death.destroy', config: {} }] },
        ],
      }),
    });
    const plane = w.spawn('fxa.Plane', 2, 1010, 1000, 40);
    const hard = w.spawn('fxa.HardPlane', 2, 1000, 1010, 40);
    // the status the sim keeps for a flying thing (EA `isAirborneTarget`)
    for (const o of [plane, hard]) o.status[0] = (o.status[0] ?? 0) | (1 << 7);
    const p = w.world.create('fxa.EmpPulse', 1, { x: 1000, y: 1000, z: 40 }, 0);
    w.world.buildComplete(p);
    w.step(12);
    expect(w.world.get(plane.id)).toBeUndefined();
    expect(w.world.get(hard.id)).toBeDefined();
  });
});

describe('leafletDrop', () => {
  it('disables enemy infantry and vehicles within 110 for 600 ticks where it lands, not allies and not what is farther', () => {
    const w = m6bAWorld();
    const enemyInfantry = w.spawn('fxa.Ranger', 2, 1050, 1000);
    const enemyTruck = w.spawn('fxa.Truck', 2, 1000, 1060);
    const farTruck = w.spawn('fxa.Truck', 2, 1300, 1000);
    const allyTruck = w.spawn('fxa.Truck', 1, 960, 1000);
    const enemyFactory = w.spawn('fxa.Factory', 2, 1000, 940); // a structure: not infantry or vehicle
    const bomb = w.world.create('fxa.Leaflet', 1, { x: 1000, y: 1000, z: 60 }, 0);
    w.world.buildComplete(bomb);
    let landed = -1;
    for (let i = 0; i < 200 && landed < 0; i++) {
      if (w.step(1).some((e) => e.type === 'objectDied' && e.victim === bomb.id)) landed = w.world.tick;
    }
    expect(landed).toBeGreaterThan(0);
    const at = (o: SimObject): boolean => isEmp(w.world.get(o.id)!);
    expect(at(enemyInfantry)).toBe(true);
    expect(at(enemyTruck)).toBe(true);
    expect(at(farTruck)).toBe(false);
    expect(at(allyTruck)).toBe(false);
    expect(at(enemyFactory)).toBe(false);
    // 20,000 ms = 600 ticks from the tick it lands
    w.step(598);
    expect(at(enemyTruck)).toBe(true);
    w.step(1);
    expect(at(enemyTruck)).toBe(false);
    expect(w.world.tick).toBe(landed + 599);
  });
});

describe('weaponBonus (Frenzy)', () => {
  it('gives allies that can attack, within 200 and not structures, frenzyOne for 300 ticks; nobody else', () => {
    const w = m6bAWorld();
    const friend = w.spawn('fxa.Gunman', 1, 1050, 1000);
    const farFriend = w.spawn('fxa.Gunman', 1, 1300, 1000);
    const enemy = w.spawn('fxa.Gunman', 2, 1020, 1000);
    const building = w.spawn('fxa.Factory', 1, 1000, 1080);
    const marker = w.world.create('fxa.FrenzyMarker', 1, { x: 1000, y: 1000, z: 0 }, 0);
    w.world.buildComplete(marker);
    w.step(2);
    const bonus = (o: SimObject): readonly string[] => (w.world.get(o.id)!.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
    expect(bonus(friend)).toContain('frenzyOne');
    expect(bonus(farFriend)).not.toContain('frenzyOne');
    expect(bonus(enemy)).not.toContain('frenzyOne');
    expect(w.world.get(building.id)!.slots.weapons).toBeUndefined();
    // the marker deleted itself a tick after it was made, and the bonus outlives it: 300 ticks from the tick it was given (T0 + 1)
    expect(w.world.get(marker.id)).toBeUndefined();
    w.step(297);
    expect(bonus(friend)).toContain('frenzyOne');
    w.step(2);
    expect(bonus(friend)).not.toContain('frenzyOne');
  });

  it('a second bonus of another type replaces the first (one temporary condition at a time)', () => {
    const w = m6bAWorld();
    const friend = w.spawn('fxa.Gunman', 1, 1050, 1000);
    const weapons = friend.slots.weapons as unknown as { doTempWeaponBonus(name: string, ticks: number): void; bonusConditions(): readonly string[] };
    weapons.doTempWeaponBonus('frenzyOne', 100);
    weapons.doTempWeaponBonus('frenzyTwo', 100);
    expect(weapons.bonusConditions()).toContain('frenzyTwo');
    expect(weapons.bonusConditions()).not.toContain('frenzyOne');
  });
});
