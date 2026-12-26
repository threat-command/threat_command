// The Neutron Missile (EA NeutronMissileUpdate.cpp, NeutronMissileSlowDeathUpdate.cpp, MissileLauncherBuildingUpdate.cpp, NeutonBlastBehavior.cpp; docs/components/superweapons.md).
// The fixture's data is the stock launcher's and missile's: power reload 360000 ms = 10,800 ticks; DoorOpenTime 8000 ms = 240, DoorWaitOpenTime 2000 = 60, DoorCloseTime 8000 = 240;
// the missile climbs 160 over SpecialSpeedTime 1500 ms (45 ticks), flies on a force-and-damping model (RelativeSpeed 2, ForwardDamping 0.1) to a point TargetFromDirectlyAbove 500 over the
// target, then falls straight down at half the speed; HeightDie kills it below 100 (after 30 ticks); DestructionDelay 3501 ms = 106 ticks; blast 6: delay 1180 ms (35.4 ticks, so the
// 36th), inner radius 60, outer 210, 3500 down to 300.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { blastDamage, missileLauncherOf, neutronMissileOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

describe('the launcher doors (MissileLauncherBuildingUpdate)', () => {
  it('open 240 ticks before the power is ready, stand open, wait 60 after the launch, close for 240', () => {
    const w = m6bAWorld();
    const l = w.spawn('fxa.NukeLauncher', 1, 300, 300);
    const doors = missileLauncherOf(l)!;
    const at = (t: number): string => {
      while (w.world.tick < t) w.step(1);
      return doors.door();
    };
    // the power is ready at 0 + 10,800; the doors start opening at 10,800 - 240 = 10,560
    expect(at(10559)).toBe('closed');
    expect(at(10560)).toBe('opening');
    expect(at(10799)).toBe('opening');
    expect(at(10800)).toBe('open'); // "had to POP the door open": it is ready this tick
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [l.id], power: 'fxa.PowerNuke', pos: { x: 1000, y: 1000 } });
    expect(at(10801)).toBe('waitingToClose');
    const F = 10801;
    // 60 ticks of waiting, then closing (the first update past F + 60), then 240 of closing (the first update past F + 61 + 240)
    expect(at(F + 60)).toBe('waitingToClose');
    expect(at(F + 61)).toBe('closing');
    expect(at(F + 301)).toBe('closing');
    expect(at(F + 302)).toBe('closed');
  });
});

describe('the missile', () => {
  function launch(targets: { x: number; y: number }[] = []) {
    const w = m6bAWorld();
    const l = w.spawn('fxa.NukeLauncher', 1, 300, 300);
    const t = targets.map((p) => w.spawn('fxa.Target', 2, p.x, p.y));
    w.step(10800 - w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [l.id], power: 'fxa.PowerNuke', pos: { x: 1000, y: 1000 } });
    w.step(1);
    const missile = w.world.objects().find((o) => o.template.id === 'fxa.NukeMissile')!;
    return { w, l, t, missile, F: w.world.tick };
  }

  it('is made by the OCL FireWeapon step aimed at the target (not at the edge point the list was placed at), rises 160 in 45 ticks, then flies on to a point 500 over the target', () => {
    const { w, missile, F } = launch();
    expect(F).toBe(10801);
    const handle = neutronMissileOf(missile)!;
    expect(w.events.filter((e) => e.type === 'projectileLaunched')).toHaveLength(1);
    // the OCL was placed at the edge near the source (300, 0); the weapon's target is the second coordinate (1000, 1000)
    const oclEvent = w.events.find((e) => e.type === 'oclRequested') as Extract<SimEvent, { type: 'oclRequested' }>;
    expect(oclEvent.pos.x).toBe(300);
    expect(oclEvent.pos.y).toBe(0);
    expect(handle.intermediate()).toEqual({ x: 1000, y: 1000, z: 500 });
    // the climb: z = launch height + 160 x (t / 45)^2 over the first 45 ticks after the launch update (which ran in the tick of the shot: the missile is made by the command and
    // updated in the same tick); x and y do not move
    const z0 = missile.pos.z;
    for (let k = 1; k < 45; k++) {
      w.step(1);
      const elapsed = w.world.tick - F;
      expect(missile.pos.x).toBe(300);
      expect(missile.pos.y).toBe(300);
      expect(missile.pos.z - z0).toBeCloseTo(160 * (elapsed / 45) * (elapsed / 45), 6);
    }
    expect(handle.state()).toBe('attack');
  });

  it('stands exactly over the target at 500, then falls on it and the blast is centred on the target whatever the flight', () => {
    const { w, missile } = launch();
    const handle = neutronMissileOf(missile)!;
    let at: { x: number; y: number; z: number } | null = null;
    for (let i = 0; i < 400 && at === null; i++) {
      w.step(1);
      if (handle.reachedIntermediate()) at = { x: missile.pos.x, y: missile.pos.y, z: missile.pos.z };
    }
    // in the tick it gets there it is put on the point (1000, 1000, 500) and then moves once, straight down: speed 2 x 0.5 = 1 along (0, 0, -1) less 0.1 of its velocity, which is
    // half of the 20 it had (terminal speed: 2 / 0.1), so it falls 0.45 x 20 + 1 = 10 (a hair less: it is not quite at terminal speed yet)
    expect(at!.x).toBe(1000);
    expect(at!.y).toBe(1000);
    expect(500 - at!.z).toBeGreaterThan(9.9);
    expect(500 - at!.z).toBeLessThan(10);
    // straight down from there
    w.step(5);
    expect(missile.pos.x).toBe(1000);
    expect(missile.pos.y).toBe(1000);
    expect(missile.pos.z).toBeLessThan(500);
    // it dies under 100 (the HeightDie) and, snapped to the ground, is where the blasts are centred
    let died = false;
    for (let i = 0; i < 300 && !died; i++) {
      died = w.step(1).some((e) => e.type === 'objectDied' && e.victim === missile.id);
    }
    expect(died).toBe(true);
    expect(missile.pos.x).toBe(1000);
    expect(missile.pos.y).toBe(1000);
    expect(missile.pos.z).toBe(0);
  });

  it('blast 6 hurts everything in 210: full 3500 inside 60, falling to 300 at 210, nothing beyond; rings 1-5 do no damage; the missile goes 106 ticks after it died', () => {
    const { w, missile } = launch([{ x: 1030, y: 1000 }, { x: 1135, y: 1000 }, { x: 1300, y: 1000 }]);
    const deathAt = (): number => (w.events.find((e) => e.type === 'objectDied' && e.victim === missile.id) as Extract<SimEvent, { type: 'objectDied' }> | undefined)?.tick ?? -1;
    for (let i = 0; i < 400 && deathAt() < 0; i++) w.step(1);
    const D = deathAt();
    expect(D).toBeGreaterThan(0);
    w.step(200);
    const hits = w.events.filter((e) => e.type === 'damaged' && e.source === missile.id) as Extract<SimEvent, { type: 'damaged' }>[];
    // the missile dies at D, its slow death starts to run at D + 1, the 36th tick after that (1180 ms = 35.4 ticks) the sixth ring goes off
    expect(hits.length).toBe(2);
    expect(hits.every((e) => e.tick === D + 37)).toBe(true);
    const byVictim = new Map(hits.map((e) => [e.victim, e.amount]));
    const targets = w.world.objects().filter((o) => o.template.id === 'fxa.Target').sort((a, b) => a.pos.x - b.pos.x);
    expect(byVictim.get(targets[0]!.id)).toBe(3500); // 30 away: inside the inner radius
    // 135 away: 3500 x (1 - (135 - 60) / (210 - 60 + 0.01)) = 1750.1167
    expect(byVictim.get(targets[1]!.id)).toBeCloseTo(3500 * (1 - 75 / 150.01), 6);
    expect(byVictim.has(targets[2]!.id)).toBe(false); // 300 away
    for (const t of targets) expect(t.slots.body!.health).toBe(100000 - (byVictim.get(t.id) ?? 0));
    // the slow death ends the missile 3501 ms = 106 ticks after it died
    const gone = w.events.find((e) => e.type === 'objectDestroyed' && e.id === missile.id)!;
    expect(gone.tick).toBe(D + 106);
  });
});

describe('blastDamage (the falloff of one ring)', () => {
  it('is the maximum inside the inner radius, falls linearly, and never goes under the minimum', () => {
    const b = { innerRadius: 60, outerRadius: 210, maxDamage: 3500, minDamage: 300 };
    expect(blastDamage(b, 0)).toBe(3500);
    expect(blastDamage(b, 60)).toBe(3500);
    expect(blastDamage(b, 135)).toBeCloseTo(1750.1167, 3);
    expect(blastDamage(b, 210)).toBe(300);
    expect(blastDamage(b, 500)).toBe(300);
  });
});

describe('neutronBlast (the Nuke Cannon shell)', () => {
  it('kills infantry in 70 and the crews of enemy vehicles (left unmanned and neutral); allies and what is beyond the radius are left alone', () => {
    const w = m6bAWorld();
    const shell = w.spawn('fxa.Shell', 1, 1000, 1000);
    const enemyInfantry = w.spawn('fxa.Ranger', 2, 1030, 1000);
    const enemyTruck = w.spawn('fxa.Truck', 2, 1000, 1040);
    const allyTruck = w.spawn('fxa.Truck', 1, 960, 1000);
    const farInfantry = w.spawn('fxa.Ranger', 2, 1100, 1000);
    w.step(2);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [shell.id] });
    w.step(3);
    expect(w.world.get(enemyInfantry.id)?.slots.body?.health ?? 0).toBe(0); // dead (or gone)
    const truck = w.world.get(enemyTruck.id)!;
    expect(truck.owner).toBe(0); // "setTeam( the neutral player's default team )"
    expect(truck.disabled[0]).not.toBe(0); // unmanned
    expect(w.world.get(allyTruck.id)!.owner).toBe(1);
    expect(w.world.get(allyTruck.id)!.disabled[0]).toBe(0);
    expect(w.world.get(farInfantry.id)!.slots.body!.health).toBe(100);
  });
});
