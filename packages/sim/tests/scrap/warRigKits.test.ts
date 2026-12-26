// The War Rig (card C3, Fray star): 600 health, and two scrap refits fitted on it the way a player fits them, the Plow and the Flak Pod. It takes no Weld Rig: it repairs what is around it already.
// A War Rig is itself a place to fit a kit beside, for the vehicles around it, but not for itself: it needs another Chop Shop, War Rig or Tinker within 150. The expected numbers are worked out by hand: a Flak Pod gun does 4.2 to an aircraft and fires every half second (eight shots in 120 ticks); a Plow passes 60 percent of a front shot.
import { describe, expect, it } from 'vitest';
import { dealWeaponDamage } from '../../src/combat/radiusDamage';
import type { WeaponBonus } from '../../src/combat/data';
import type { WeaponDef } from '../../src/contracts';
import { setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';
import type { SimObject } from '../../src';

const ARGENT = 1;
const FRAY = 3;
const FLAK_POD = 'u2050.Upgrade_FlakPod';
const PLOW = 'u2050.Upgrade_Plow';
const WELD_RIG = 'u2050.Upgrade_WeldRig';

/** Fits a kit the way a player does: the scrap is in hand, the command is given, and two ticks pass. */
function fit(g: U2050World, unit: SimObject, kit: string): void {
  g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [unit.id], kit });
  g.run(2);
}

describe('the War Rig has 600 health (the Magpie has 400, the Rattler 220)', () => {
  it('a War Rig starts with 600 health', () => {
    const g = u2050World(3);
    const rig = g.make('u2050.WarRig', FRAY, 500, 500);
    expect(rig.slots.body!.maxHealth).toBe(600);
    expect(rig.slots.body!.health).toBe(600);
  });
});

describe('a War Rig takes the Plow and the Flak Pod, and no Weld Rig', () => {
  it('a War Rig beside a Chop Shop is fitted with the Plow for 80 scrap', () => {
    const g = u2050World(3);
    const rig = g.make('u2050.WarRig', FRAY, 500, 500);
    g.make('u2050.ChopShop', FRAY, 500, 580);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, rig, PLOW);
    expect(rig.upgrades.has(PLOW)).toBe(true);
    expect(g.world.players[FRAY]?.scrap).toBe(120);
  });

  it('the Plow on a War Rig cuts a shot from its front arc to 60 of 100, and leaves a side shot whole', () => {
    const shot = { id: 'test.Shot', primaryDamage: 100, primaryRadius: 0, secondaryDamage: 0, secondaryRadius: 0, damageType: 'armorPiercing', deathType: 'NORMAL', radiusDamageAffects: [], targets: [], bonuses: [], native: {} } as unknown as WeaponDef;
    const bonus: WeaponBonus = { damage: 1, radius: 1, range: 1, rateOfFire: 1, preAttack: 1 };
    const hit = (dx: number, dy: number): number => {
      const g = u2050World(3);
      const rig = g.make('u2050.WarRig', FRAY, 500, 500);
      rig.yaw = 0;
      g.make('u2050.ChopShop', FRAY, 500, 580);
      const shooter = g.make('u2050.Hail', ARGENT, 500 + dx, 500 + dy);
      (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
      g.run(2);
      fit(g, rig, PLOW);
      const body = rig.slots.body!;
      const before = body.health;
      dealWeaponDamage(g.world, { weapon: shot, bonus, sourceId: shooter.id, sourcePlayer: ARGENT, victimId: rig.id, pos: rig.pos, selfIds: [] });
      return before - body.health;
    };
    expect(hit(100, 0)).toBeCloseTo(60, 5); // from the front
    expect(hit(0, 100)).toBeCloseTo(100, 5); // from the side
  });

  it('a War Rig beside a Chop Shop is fitted with the Flak Pod and shoots an aircraft for 33.6 in 120 ticks; unfitted it shoots it for nothing', () => {
    const damage = (fitted: boolean): number => {
      const g = u2050World(3);
      const rig = g.make('u2050.WarRig', FRAY, 500, 500);
      g.make('u2050.ChopShop', FRAY, 500, 580);
      const ferry = g.make('u2050.Ferry', ARGENT, 600, 500, 40); // 100 away, in the air
      setStatus(ferry.status, 'airborneTarget', true);
      (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
      g.run(2);
      if (fitted) fit(g, rig, FLAK_POD);
      expect(rig.upgrades.has(FLAK_POD)).toBe(fitted);
      const before = ferry.slots.body!.health;
      g.run(120);
      return before - ferry.slots.body!.health;
    };
    expect(damage(false)).toBe(0);
    expect(damage(true)).toBeCloseTo(33.6, 5);
  });

  it('the Weld Rig is refused on a War Rig: the War Rig already repairs the vehicles around it', () => {
    const g = u2050World(3);
    const rig = g.make('u2050.WarRig', FRAY, 500, 500);
    g.make('u2050.ChopShop', FRAY, 500, 580);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, rig, WELD_RIG);
    expect(rig.upgrades.has(WELD_RIG)).toBe(false);
    expect(g.world.players[FRAY]?.scrap).toBe(200);
  });
});

describe('a War Rig fits kits to the vehicles around it', () => {
  it('a Magpie beside a War Rig (no Chop Shop near) is fitted with the Plow', () => {
    const g = u2050World(3);
    const magpie = g.make('u2050.Magpie', FRAY, 400, 400);
    g.make('u2050.WarRig', FRAY, 400, 520); // 120 away
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, magpie, PLOW);
    expect(magpie.upgrades.has(PLOW)).toBe(true);
  });

  it('a War Rig is not a place to fit a kit to itself: a War Rig alone is refused the Plow', () => {
    const g = u2050World(3);
    const rig = g.make('u2050.WarRig', FRAY, 400, 400);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, rig, PLOW);
    expect(rig.upgrades.has(PLOW)).toBe(false);
  });
});
