// The armed Stratos (Skyward, 2026-12-13): two light guns on one turret, ground targets and drones only, its own Mesh giving the gun its reach. On the committed 2050 rules;
// hard-coded expected values from the proposal (a Talon gun's DPS halved, range inside the 250 Mesh radius, no aircraft).
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';

const ME = 1;
const ENEMY = 2;

const weapon = (id: string): Record<string, any> => {
  const w = u2050World();
  const def = w.world.content.weapons.get(id)! as unknown as Record<string, any>;
  return def;
};

function scene(): { w: ReturnType<typeof u2050World>; stratos: SimObject; shots: () => SimEvent[] } {
  const w = u2050World(5);
  const stratos = w.make('u2050.Stratos', ME, 1500, 1500, 120);
  stratos.layer = 'air';
  w.run(2);
  const shots = (): SimEvent[] => w.events.filter((e) => e.type === 'weaponFired' && e.source === stratos.id);
  return { w, stratos, shots };
}

const hp = (o: SimObject): number => o.slots.body!.health;
const maxHp = (o: SimObject): number => o.slots.body!.maxHealth;

describe('the Stratos gun on the committed rules', () => {
  it('is two muzzles of small arms on one turret: damage 7 every 400 ms (17.5 DPS, half the Talon gun), range 190 inside the Mesh, ground and drones only', () => {
    const gun = weapon('u2050.Weapon_StratosGun');
    expect(gun).toMatchObject({ primaryDamage: 7, secondaryDamage: 0, damageType: 'smallArms', delayMinTicks: 12, range: 190, minRange: 0, targets: ['ground', 'drone'] });
    const talon = weapon('u2050.Weapon_TalonGun');
    expect(talon).toMatchObject({ primaryDamage: 7, delayMinTicks: 6, range: 130, targets: ['ground'] });
    const dps = (w: Record<string, any>): number => (Number(w.primaryDamage) * 30) / Number(w.delayMinTicks);
    expect(dps(gun) * 2).toBe(dps(talon)); // 17.5 against 35: about half
  }, 60_000);

  it('carries a detector and no stealth: it sees hidden units, and it does not hide while still', () => {
    const w = u2050World();
    const stratos = w.world.content.template('u2050.Stratos')!;
    const types = stratos.components.map((c) => c.type);
    expect(types).toContain('stealthDetector');
    expect(types).not.toContain('stealth');
    expect(((stratos.components.find((c) => c.type === 'stealthDetector')!.config as { detectionRange: number }).detectionRange)).toBe(0); // over its own vision
    expect(stratos.kinds).toContain('canAttack');
    expect(stratos.cost).toMatchObject({ money: 900, buildTimeSec: 14 });
  }, 60_000);

  it('fires on a ground unit and on a drone, and its own Mesh gives the gun the reach to hit one at 220', () => {
    const { w, stratos, shots } = scene();
    const levy = w.make('u2050.Levy', ENEMY, 1720, 1500);
    const drone = w.make('u2050.SwarmDrone', ENEMY, 1500, 1720);
    const levyStart = hp(levy);
    const droneStart = hp(drone);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [stratos.id], target: levy.id });
    w.until(() => hp(levy) < levyStart, 300);
    expect(hp(levy)).toBeLessThan(levyStart);
    expect(shots().length).toBeGreaterThan(0);
    expect(shots().every((e) => e.type === 'weaponFired' && e.weapon === 'u2050.Weapon_StratosGun')).toBe(true);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [stratos.id], target: drone.id });
    w.until(() => hp(drone) < droneStart, 300);
    expect(hp(drone)).toBeLessThan(droneStart);
  }, 60_000);

  it('refuses an aircraft: ordered at a Talon in range it fires nothing and the Talon takes no damage', () => {
    const { w, stratos, shots } = scene();
    const talon = w.make('u2050.Talon', ENEMY, 1600, 1500, 120);
    talon.layer = 'air';
    const start = hp(talon);
    w.world.enqueue({ type: 'attackObject', player: ME, objects: [stratos.id], target: talon.id });
    w.run(400);
    expect(shots()).toEqual([]);
    expect(hp(talon)).toBe(start);
    expect(maxHp(talon)).toBe(start);
  }, 60_000);
});
