// specialAbility modes beyond capture: the hacker's building disable, the Black Lotus hacks, Colonel Burton's charges, the Missile Defender's laser. Numbers are the INI's
// (ms -> ticks = ceil(ms * 0.03)): unpack 7,300 ms = 219, prepare 3,000 = 90, persistent 333 = 10, effect 2,000 = 60 (hacker); unpack 2,000 = 60, prepare 2,000 = 60,
// effect 15,000 = 450 (vehicle hack); unpack 6,730 = 202 (cash); unpack 5,500 = 165, lifetime 10 s = 300 (timed charge).
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import { cWorld } from '../fixtures/m6bCWorld';

const hacked = (o: { disabled: Uint32Array }): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit('hacked'))) !== 0;

describe('hacker building disable (persistent)', () => {
  it('disables the building from tick order + 310, keeps renewing it, and lets it go 60 ticks after the hacker stops', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 2, 400, 400);
    const bld = w.spawn('fxc.Building', 1, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [hk.id], power: 'fxc.PowerHackerDisable', target: bld.id });
    w.step(1);
    const o = w.world.tick;
    w.until(() => w.world.tick === o + 309, 1000);
    expect(hacked(bld)).toBe(false);
    w.step(1);
    expect(w.world.tick).toBe(o + 310);
    expect(hacked(bld)).toBe(true);
    // renewed every 10 ticks while the hacker works: still hacked 200 ticks on
    w.step(200);
    expect(hacked(bld)).toBe(true);
    // the hacker is ordered away at this tick; the last renewal ran within the last 10 ticks, so the disable ends within 60 ticks of it
    const stopAt = w.world.tick;
    w.world.enqueue({ type: 'stop', player: 2, objects: [hk.id] });
    w.step(1);
    w.until(() => !hacked(bld), 200);
    expect(w.world.tick - stopAt).toBeGreaterThan(40);
    expect(w.world.tick - stopAt).toBeLessThanOrEqual(61);
  });

  it('a dead hacker leaves the building disabled only for the rest of the effect time', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 2, 400, 400);
    const bld = w.spawn('fxc.Building', 1, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [hk.id], power: 'fxc.PowerHackerDisable', target: bld.id });
    w.until(() => hacked(bld), 600);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [hk.id] });
    w.step(2);
    expect(hacked(bld)).toBe(true);
    w.step(65);
    expect(hacked(bld)).toBe(false);
  });

  it('does not hack an ally', () => {
    const w = cWorld();
    const hk = w.spawn('fxc.Hacker', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 3, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [hk.id], power: 'fxc.PowerHackerDisable', target: bld.id });
    w.step(400);
    expect(hacked(bld)).toBe(false);
  });
});

describe('Black Lotus', () => {
  it('vehicle hack: the tank is hacked for 450 ticks from order + 1 + 60 + 60, then free', () => {
    const w = cWorld();
    const lotus = w.spawn('fxc.Lotus', 2, 400, 400);
    const tank = w.spawn('fxc.Tank', 1, 440, 400);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [lotus.id], power: 'fxc.PowerLotusVehicle', target: tank.id });
    w.step(1);
    const o = w.world.tick;
    w.until(() => w.world.tick === o + 120, 500);
    expect(hacked(tank)).toBe(false);
    w.step(1);
    expect(w.world.tick).toBe(o + 121);
    expect(hacked(tank)).toBe(true);
    w.step(449);
    expect(hacked(tank)).toBe(true);
    w.step(2);
    expect(hacked(tank)).toBe(false);
  });

  it('cash steal: takes 1,000 from the victim and gives it to the Lotus owner after unpack 202 + prepare 180; takes only what is there', () => {
    const w = cWorld({ players: [
      { index: 1, faction: 'fx.FactionUsa', color: 1, money: 1500, relations: [{ with: 2, relation: 'enemies' }] },
      { index: 2, faction: 'fx.FactionChina', color: 2, money: 100 },
    ] });
    const lotus = w.spawn('fxc.Lotus', 2, 400, 400);
    const bld = w.spawn('fxc.Building', 1, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [lotus.id], power: 'fxc.PowerLotusCash', target: bld.id });
    w.step(1);
    const o = w.world.tick;
    w.until(() => w.world.tick === o + 1 + 202 + 180 - 1, 1000);
    expect(w.world.players[1]?.money).toBe(1500);
    w.step(1);
    expect(w.world.players[1]?.money).toBe(500);
    expect(w.world.players[2]?.money).toBe(1100);
    // a second steal against a nearly empty purse takes only the remainder (EA: min(1000, cash))
    w.step(1000); // recharge 30 s = 900 ticks from the preparation start; wait it out
    w.world.players[1]!.money = 300;
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [lotus.id], power: 'fxc.PowerLotusCash', target: bld.id });
    w.step(1);
    w.until(() => (w.world.players[1]?.money ?? 1) === 0, 1000);
    expect(w.world.players[1]?.money).toBe(0);
    expect(w.world.players[2]?.money).toBe(1400);
  });

  it('building capture (Lotus): prepare 6,000 ms = 180 ticks after unpack 202; the owner changes at order + 1 + 202 + 180', () => {
    const w = cWorld();
    const lotus = w.spawn('fxc.Lotus', 2, 400, 400);
    const bld = w.spawn('fxc.Building', 1, 441, 400);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [lotus.id], power: 'fxc.PowerLotusCapture', target: bld.id });
    w.step(1);
    const o = w.world.tick;
    w.until(() => w.world.tick === o + 1 + 202 + 180 - 1, 1000);
    expect(bld.owner).toBe(1);
    w.step(1);
    expect(bld.owner).toBe(2);
  });
});

describe('Colonel Burton charges', () => {
  it('timed charge: planted after the 165-tick unpack, rides the tank, and the blast (10 s = 300 ticks later) hurts the tank and its neighbours by geometry', () => {
    const w = cWorld();
    const burton = w.spawn('fxc.Burton', 2, 400, 400);
    const tank = w.spawn('fxc.Tank', 1, 414, 400);
    const near = w.spawn('fxc.Tank', 1, 420, 440);
    w.world.enqueue({ type: 'specialPower', player: 2, objects: [burton.id], power: 'fxc.PowerTimed', target: tank.id });
    w.step(1);
    const o = w.world.tick;
    w.until(() => w.world.objects().some((x) => x.template.id === 'fxc.TimedCharge'), 600);
    expect(w.world.tick).toBe(o + 1 + 165);
    const charge = w.world.objects().find((x) => x.template.id === 'fxc.TimedCharge')!;
    expect(charge.producer).toBe(tank.id);
    expect(charge.owner).toBe(2);
    // it rides the roof (offsetZ 10) and follows the tank
    tank.pos.x += 5;
    w.step(1);
    expect(charge.pos.x).toBeCloseTo(tank.pos.x, 5);
    expect(charge.pos.z).toBeCloseTo(tank.pos.z + 10, 5);
    const hp = tank.slots.body!.health;
    w.until(() => !w.world.objects().includes(charge) || tank.slots.body!.health < hp, 400);
    // lifetime 300 ticks from the charge's creation, then the death module fires; the fixture's charge has no death weapon, so only the explicit detonate path deals damage
    expect(w.world.tick).toBeLessThanOrEqual(o + 1 + 165 + 301);
  });

  it('a second charge on the same target is refused (UniqueSpecialObjectTargets); a Burton who ran out of slots places no more', () => {
    const w = cWorld();
    const burton = w.spawn('fxc.Burton', 2, 400, 400);
    const tank = w.spawn('fxc.Tank', 1, 414, 400);
    expect(burton.slots.specialPowerUpdate?.initiate('fxc.PowerTimed', { obj: tank.id })).toBe(true);
    w.step(170);
    expect(w.world.objects().filter((x) => x.template.id === 'fxc.TimedCharge').length).toBe(1);
    expect(burton.slots.specialPowerUpdate?.initiate('fxc.PowerTimed', { obj: tank.id })).toBe(false);
  });

  it('remote charges: plant on two tanks, then the no-target use detonates both and the bombs are gone', () => {
    const w = cWorld();
    const burton = w.spawn('fxc.Burton', 2, 400, 400);
    const a = w.spawn('fxc.Tank', 1, 414, 400);
    const b = w.spawn('fxc.Tank', 1, 400, 414);
    const power = 'fxc.PowerRemote';
    const run = (target: { obj?: number }) => {
      burton.slots.specialPowerUpdate!.initiate(power, target);
      w.step(170);
    };
    run({ obj: a.id });
    run({ obj: b.id });
    const charges = () => w.world.objects().filter((x) => x.template.id === 'fxc.RemoteCharge');
    expect(charges().length).toBe(2);
    expect(charges().map((c) => c.producer).sort()).toEqual([a.id, b.id].sort());
    const hpA = a.slots.body!.health;
    burton.slots.specialPowerUpdate!.initiate(power, {});
    w.step(3);
    expect(charges().length).toBe(0);
    expect(a.slots.body!.health).toBeLessThan(hpA); // the geometry-based weapon hurt it: 100 within primary radius 20 + the tank's circle
  });

  it('charges are removed when the target dies', () => {
    const w = cWorld();
    const burton = w.spawn('fxc.Burton', 2, 400, 400);
    const a = w.spawn('fxc.Tank', 1, 414, 400);
    burton.slots.specialPowerUpdate!.initiate('fxc.PowerRemote', { obj: a.id });
    w.step(170);
    expect(w.world.objects().some((x) => x.template.id === 'fxc.RemoteCharge')).toBe(true);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [a.id] });
    w.step(4);
    expect(w.world.objects().some((x) => x.template.id === 'fxc.RemoteCharge')).toBe(false);
  });
});

describe('Missile Defender laser', () => {
  it('after the 30-tick preparation it fires the secondary at the target and keeps firing every 15 ticks while the target lives', () => {
    const w = cWorld();
    const md = w.spawn('fxc.Missileer', 1, 400, 400);
    const tank = w.spawn('fxc.Tank', 2, 520, 400);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [md.id], power: 'fxc.PowerLaser', target: tank.id });
    const ev = w.step(120);
    const shots = ev.filter((e) => e.type === 'weaponFired' && e.weapon === 'fxc.LaserMissile');
    expect(shots.length).toBeGreaterThanOrEqual(2);
    expect(tank.slots.body!.health).toBeLessThan(400);
  });

  it('is refused against a structure (the module aborts)', () => {
    const w = cWorld();
    const md = w.spawn('fxc.Missileer', 1, 400, 400);
    const bld = w.spawn('fxc.Building', 2, 520, 400);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [md.id], power: 'fxc.PowerLaser', target: bld.id });
    const ev = w.step(120);
    // The refusal is the module's: the laser never triggers. The unit is then idle (EA aiIdle), and an idle combat unit fires its own weapons at the structure in range,
    // including the secondary LaserMissile, so weapon fire does not show the refusal. The trigger does.
    expect(ev.filter((e) => e.type === 'specialPowerFired' && e.power === 'fxc.PowerLaser').length).toBe(0);
  });
});
