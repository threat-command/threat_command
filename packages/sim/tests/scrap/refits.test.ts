// Fray's scrap refits (card C3, first star): the Flak Pod gives a Rattler anti-air, the Plow cuts the damage a Magpie takes from its front arc, the Weld Rig heals the unit and the vehicles
// near it, and every refit is fitted beside a Chop Shop, a War Rig or a Tinker of the owner's. Each is fitted the way a player fits it (scrap, the `fitKit` command). The expected numbers are
// worked out by hand and written here: a Flak Pod gun does 6 and 4.2 to an aircraft; a Weld Rig heals 5 health a second; a Plow passes 60 percent of a front shot.
import { describe, expect, it } from 'vitest';
import { dealWeaponDamage } from '../../src/combat/radiusDamage';
import type { WeaponBonus } from '../../src/combat/data';
import { TICKS_PER_SECOND } from '../../src/contracts';
import type { WeaponDef } from '../../src/contracts';
import { DAMAGE_UNRESISTABLE, makeDamageInfo } from '../../src/combat/damage';
import { setStatus } from '../../src/core/status';
import type { SimObject } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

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

describe('the Flak Pod: a Rattler gets an anti-air gun beside its cannon', () => {
  it('a fitted Rattler shoots an aircraft for 33.6 in 120 ticks (eight flak shots of 4.2); the unfitted one shoots it for nothing', () => {
    const damage = (fitted: boolean): number => {
      const g = u2050World(3);
      const rattler = g.make('u2050.Rattler', FRAY, 500, 500);
      g.make('u2050.ChopShop', FRAY, 500, 580);
      const ferry = g.make('u2050.Ferry', ARGENT, 600, 500, 40); // 100 away, in the air
      setStatus(ferry.status, 'airborneTarget', true);
      (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
      g.run(2);
      if (fitted) fit(g, rattler, FLAK_POD);
      expect(rattler.upgrades.has(FLAK_POD)).toBe(fitted);
      const before = ferry.slots.body!.health;
      g.run(120);
      return before - ferry.slots.body!.health;
    };
    expect(damage(false)).toBe(0);
    expect(damage(true)).toBeCloseTo(33.6, 5);
  });
});

describe('the Plow: a Magpie takes 60 percent of a shot from its front arc and the full shot from its sides and rear', () => {
  // A plain armour-piercing shot of 100 with no radius, fired by an enemy from `at` at the Magpie (facing east, yaw 0), through the same seam a gun's shot takes.
  const shot = { id: 'test.Shot', primaryDamage: 100, primaryRadius: 0, secondaryDamage: 0, secondaryRadius: 0, damageType: 'armorPiercing', deathType: 'NORMAL', radiusDamageAffects: [], targets: [], bonuses: [], native: {} } as unknown as WeaponDef;
  const bonus: WeaponBonus = { damage: 1, radius: 1, range: 1, rateOfFire: 1, preAttack: 1 };

  function hit(fitted: boolean, dx: number, dy: number): number {
    const g = u2050World(3);
    const magpie = g.make('u2050.Magpie', FRAY, 500, 500);
    magpie.yaw = 0;
    g.make('u2050.ChopShop', FRAY, 500, 580);
    const shooter = g.make('u2050.Hail', ARGENT, 500 + dx, 500 + dy);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    if (fitted) fit(g, magpie, PLOW);
    const body = magpie.slots.body!;
    const before = body.health;
    dealWeaponDamage(g.world, { weapon: shot, bonus, sourceId: shooter.id, sourcePlayer: ARGENT, victimId: magpie.id, pos: magpie.pos, selfIds: [] });
    return before - body.health;
  }

  it('from the front (100 ahead) a fitted Plow passes 60 of the 100; the unfitted Magpie takes all of it', () => {
    expect(hit(false, 100, 0)).toBeCloseTo(100, 5);
    expect(hit(true, 100, 0)).toBeCloseTo(60, 5);
  });

  it('from the sides and the rear the fitted Plow changes nothing: 100 of the 100', () => {
    expect(hit(true, 0, 100)).toBeCloseTo(100, 5); // north: a side
    expect(hit(true, 0, -100)).toBeCloseTo(100, 5); // south: the other side
    expect(hit(true, -100, 0)).toBeCloseTo(100, 5); // west: the rear
  });
});

describe('the Weld Rig: the unit and the vehicles near it heal 5 health a second', () => {
  it('a half-health Rattler beside a fitted Magpie gains 25 in 5 seconds (5 a second)', () => {
    const g = u2050World(3);
    const magpie = g.make('u2050.Magpie', FRAY, 500, 500);
    const rattler = g.make('u2050.Rattler', FRAY, 560, 500);
    g.make('u2050.ChopShop', FRAY, 500, 580);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, magpie, WELD_RIG);
    const body = rattler.slots.body!;
    body.health = body.maxHealth / 2;
    const before = body.health;
    g.run(5 * TICKS_PER_SECOND);
    expect(body.health - before).toBeCloseTo(25, 5);
  });

  it('a half-health Magpie (200 of 400) is full 40 seconds later with one welder beside it, and with three (one welder heals a target at a time, so they do not stack)', () => {
    const seconds = (welders: number): number => {
      const g = u2050World(3);
      const magpie = g.make('u2050.Magpie', FRAY, 500, 500);
      const rigs = [g.make('u2050.Rattler', FRAY, 520, 500), g.make('u2050.Rattler', FRAY, 500, 540), g.make('u2050.Rattler', FRAY, 480, 500)].slice(0, welders);
      g.make('u2050.ChopShop', FRAY, 500, 580);
      (g.world.players[FRAY] as { scrap?: number }).scrap = 1000;
      g.run(2);
      for (const r of rigs) fit(g, r, WELD_RIG);
      fit(g, magpie, WELD_RIG);
      const body = magpie.slots.body!;
      body.health = body.maxHealth / 2;
      let ticks = 0;
      while (body.health < body.maxHealth && ticks < 60 * TICKS_PER_SECOND) { g.run(1); ticks++; }
      return ticks / TICKS_PER_SECOND;
    };
    expect(seconds(1)).toBeCloseTo(40, 0);
    expect(seconds(3)).toBeCloseTo(40, 0);
  });

  it('the unit itself mends only after 5 seconds unshot: a Magpie hit by 100 mends nothing for 5 seconds, then 5 a second (25 by 9 seconds)', () => {
    const g = u2050World(3);
    const magpie = g.make('u2050.Magpie', FRAY, 500, 500);
    g.make('u2050.ChopShop', FRAY, 500, 580);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, magpie, WELD_RIG);
    const body = magpie.slots.body!;
    const full = body.health;
    g.world.damage(magpie.id, makeDamageInfo({ source: null, sourcePlayer: null, damageType: DAMAGE_UNRESISTABLE, deathType: 'NORMAL', amount: 100 }));
    const hit = body.health;
    expect(hit).toBeLessThan(full);
    g.run(4.5 * TICKS_PER_SECOND); // 4.5 seconds: still inside the five-second delay
    expect(body.health).toBeCloseTo(hit, 5);
    g.run(4.5 * TICKS_PER_SECOND); // 9 seconds: pulses at 5, 6, 7, 8 and 9 seconds
    expect(body.health - hit).toBeCloseTo(25, 5);
  });
});

describe('a refit is fitted beside a Tinker as well as a Chop Shop or a War Rig', () => {
  it('a Rattler is fitted with a Weld Rig next to the owner\'s Tinker and refused when the Tinker is 400 away', () => {
    const g = u2050World(3);
    const rattler = g.make('u2050.Rattler', FRAY, 400, 400);
    g.make('u2050.Tinker', FRAY, 400, 520); // 120 away
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, rattler, WELD_RIG);
    expect(rattler.upgrades.has(WELD_RIG)).toBe(true);
    expect(g.world.players[FRAY]?.scrap).toBe(120);

    const h = u2050World(3);
    const far = h.make('u2050.Rattler', FRAY, 400, 400);
    h.make('u2050.Tinker', FRAY, 400, 800); // 400 away
    (h.world.players[FRAY] as { scrap?: number }).scrap = 200;
    h.run(2);
    fit(h, far, WELD_RIG);
    expect(far.upgrades.has(WELD_RIG)).toBe(false);
    expect(h.world.players[FRAY]?.scrap).toBe(200);
  });

  it('a Tinker of another player is no place to fit: an enemy Tinker beside the Rattler does not count', () => {
    const g = u2050World(3);
    const rattler = g.make('u2050.Rattler', FRAY, 400, 400);
    g.make('u2050.Tinker', ARGENT, 400, 520);
    (g.world.players[FRAY] as { scrap?: number }).scrap = 200;
    g.run(2);
    fit(g, rattler, WELD_RIG);
    expect(rattler.upgrades.has(WELD_RIG)).toBe(false);
  });
});
