// The Spectre Gunship (EA SpectreGunshipDeploymentUpdate.cpp, SpectreGunshipUpdate.cpp; docs/components/spectre.md). The fixture (tests/fixtures/m6bA.ts): a 2,000 x 2,000 map, the
// power aimed at (1000, 1000); `CreateLocation` farthest from the target: EA tests `x < width / 2` (1000 < 1000 is false), so the ship is made at the (lo.x, lo.y) corner (0, 0), pointing
// at the target; the transit locomotor (290 per s), then the orbit one (120 per s). GunshipOrbitRadius 250, OrbitTime 10000 ms = 300 ticks, HowitzerFiringRate 300 ms = 9 ticks,
// HowitzerFollowLag 400 ms = 12, StrafingIncrement 20, ReticleRadius 25, AttackAreaRadius 200, RandomOffsetForHowitzer 20; the power reloads in 30 s = 900 ticks.
import { describe, expect, it } from 'vitest';
import { disabledMask } from '@threat-command/packs/sim';
import { spectreOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';
import type { M6bAWorld } from '../fixtures/m6bAWorld';

function fire(opts: { human?: boolean; enemies?: { x: number; y: number }[] } = {}) {
  const players = [
    { index: 1, faction: 'fx.FactionUsa', color: 1, money: 5000, type: opts.human === false ? ('computer' as const) : ('human' as const), relations: [{ with: 2, relation: 'enemies' as const }] },
    { index: 2, faction: 'fx.FactionChina', color: 2, money: 5000 },
  ];
  const w = m6bAWorld({ players });
  const centre = w.spawn('fxa.SpecCenter', 1, 200, 200);
  const enemies = (opts.enemies ?? []).map((p) => w.spawn('fxa.Target', 2, p.x, p.y));
  w.step(901 - w.world.tick); // the power reloads in 900 ticks
  w.world.enqueue({ type: 'specialPower', player: 1, objects: [centre.id], power: 'fxa.PowerSpectre', pos: { x: 1000, y: 1000 } });
  w.step(1);
  const ship = w.world.objects().find((o) => o.template.id === 'fxa.Gunship')!;
  return { w, centre, ship, enemies, F: w.world.tick };
}

const flat2d = (w: M6bAWorld, id: number, x: number, y: number): number => {
  const o = w.world.get(id)!;
  return Math.sqrt((o.pos.x - x) * (o.pos.x - x) + (o.pos.y - y) * (o.pos.y - y));
};

describe('the deployment', () => {
  it('makes a gunship at the corner farthest from the target, pointing at it, at the locomotor\'s height; the gunner aboard is held; both powers are recharging', () => {
    const { w, centre, ship, F } = fire();
    expect(F).toBe(902);
    const handle = spectreOf(ship)!;
    expect(handle.status()).toBe('inserting');
    // made at (0, 0) at height 130, yaw atan2(1000, 1000) = pi / 4 (the ship moved once in the tick it was made: the first physics step)
    expect(ship.pos.x).toBeLessThan(10);
    expect(ship.pos.y).toBeLessThan(10);
    expect(Math.abs(ship.yaw - Math.PI / 4)).toBeLessThan(0.05);
    expect(ship.owner).toBe(1);
    // the gunner is carried in the ship, paralysed until it is in orbit
    const gunner = w.world.get(handle.gunner()!)!;
    expect(gunner.containedBy).toBe(ship.id);
    expect((gunner.disabled[0] ?? 0) & disabledMask(['paralyzed'])).not.toBe(0);
    // the centre's power is spent, and so is the ship's own copy; "markSpecialPowerTriggered" ran for each: two specialPowerFired
    const slot = w.world.powers.slotsOf(centre)[0]!;
    expect(slot.readyTick()).toBe(F + 900);
    expect(w.events.filter((e) => e.type === 'specialPowerFired' && e.power === 'fxa.PowerSpectre')).toHaveLength(2);
  });
});

describe('the orbit', () => {
  it('goes into orbit the first tick it is within 250 of the target, stays 300 ticks, then departs and is deleted off the map', () => {
    const { w, ship } = fire();
    const handle = spectreOf(ship)!;
    let enterTick = -1;
    let prev = flat2d(w, ship.id, 1000, 1000);
    for (let i = 0; i < 1500 && enterTick < 0; i++) {
      w.step(1);
      const d = flat2d(w, ship.id, 1000, 1000);
      if (handle.status() === 'orbiting') {
        enterTick = w.world.tick;
        // inserting until the ship is closer than the orbit radius: this is the first tick that holds
        expect(d).toBeLessThan(250);
        expect(prev).toBeGreaterThanOrEqual(250);
      }
      prev = d;
    }
    expect(enterTick).toBeGreaterThan(0);
    // the satellite point is the mix scaled by 250 WITHOUT being normalised (EA scales `perigee x n1 + apogee x n2`, whose length is sqrt(0.7^2 + 0.3^2) = 0.7616): on a circle of radius 190.39
    const sat = handle.satellite();
    expect(Math.sqrt((sat.x - 1000) * (sat.x - 1000) + (sat.y - 1000) * (sat.y - 1000))).toBeCloseTo(250 * Math.sqrt(0.7 * 0.7 + 0.3 * 0.3), 6);
    // the gunner is freed
    expect((w.world.get(handle.gunner()!)!.disabled[0] ?? 0) & disabledMask(['paralyzed'])).toBe(0);
    // OrbitTime 300 ticks: departing at the update of enterTick + 300
    w.step(299);
    expect(handle.status()).toBe('orbiting');
    w.step(1);
    expect(handle.status()).toBe('departing');
    expect(w.world.tick).toBe(enterTick + 300);
    // the gunner is gone with the cleanup; the ship leaves straight ahead and is deleted once off the map
    expect(w.world.get(handle.gunner()!)).toBeUndefined();
    let gone = false;
    for (let i = 0; i < 1500 && !gone; i++) {
      w.step(1);
      gone = w.world.get(ship.id) === undefined;
    }
    expect(gone).toBe(true);
  });

  it('the insertion point mixes the perigee and apogee directions at the (clamped) slope: for a ship on the diagonal it is 250 x (0.7 p + 0.3 a) from the target', () => {
    const { w, ship } = fire();
    const handle = spectreOf(ship)!;
    w.step(1);
    // the ship is at about (10, 10) heading in from the lo corner: p = unit(ship - target), a = (-p.y, p.x); the point = target + 250 (0.7 p + 0.3 a)
    const px0 = ship.pos.x - 1000;
    const py0 = ship.pos.y - 1000;
    const l = Math.sqrt(px0 * px0 + py0 * py0);
    const p = { x: px0 / l, y: py0 / l };
    const a = { x: -p.y, y: p.x };
    const sat = handle.satellite();
    expect(sat.x).toBeCloseTo(1000 + 250 * (0.7 * p.x + 0.3 * a.x), 6);
    expect(sat.y).toBeCloseTo(1000 + 250 * (0.7 * p.y + 0.3 * a.y), 6);
  });
});

describe('firing', () => {
  it('a human aims the reticle: the gunner fires at what is in it, the aim walks 20 per tick onto it, and the howitzer follows once the aim has sat on the spot 12 ticks', () => {
    // an enemy structure 40 off the target, outside the reticle radius until the reticle is moved onto it; it needs 100,000 hp to outlast a minute of fire
    const { w, ship } = fire({ enemies: [{ x: 1040, y: 1000 }] });
    const handle = spectreOf(ship)!;
    const target = w.world.objects().find((o) => o.template.id === 'fxa.Target')!;
    for (let i = 0; i < 1500 && handle.status() !== 'orbiting'; i++) w.step(1);
    expect(handle.status()).toBe('orbiting');
    // with the reticle at the target point (1000, 1000) nothing is in it (the lamp is 40 away, the reticle 25): the aim stays at the target
    w.step(30);
    expect(handle.gattlingTarget().x).toBeCloseTo(1000, 6);
    handle.setOverridableDestination({ x: 1040, y: 1000 });
    const hp0 = target.slots.body!.health;
    w.step(120);
    // the gunner and the howitzer have hurt it; each howitzer shell is 200 explosion damage in radius 30 around the aim point plus up to 20 either way, and each gunner shot 10
    const hurt = hp0 - w.world.get(target.id)!.slots.body!.health;
    // (the armour of the target takes explosion at 100 %: every hit is a whole 10 or 200)
    expect(hurt).toBeGreaterThanOrEqual(200);
    expect(hurt % 10).toBe(0);
    // the aim point has walked toward the target, 20 a tick, and sits on it
    expect(handle.gattlingTarget().x).toBeCloseTo(1040, 6);
    expect(handle.gattlingTarget().y).toBeCloseTo(1000, 6);
  });
});
