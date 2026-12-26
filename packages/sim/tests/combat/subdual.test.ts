// Subdual (docs/components/disabled.md "Subdual", combat/subdual.ts). Fixture numbers by hand: a tank of 200 health with a subdual cap of 400, healing 50 every 1,000 ms = 30 ticks;
// the ECM's shot adds 100 subdual a second. The pool reaches the max health (200) with the second shot, and the disable ends when the heals take it back under 200.
import { describe, expect, it } from 'vitest';
import { disabledBit } from '@threat-command/packs/sim';
import type { SimObject } from '../../src';
import { cWorld } from '../fixtures/m6bCWorld';
import { bodyOf } from '../../src/combat/slots';

const subdued = (o: SimObject): boolean => ((o.disabled[0] ?? 0) & (1 << disabledBit('subdued'))) !== 0;
const hit = (w: ReturnType<typeof cWorld>, victim: SimObject, type: string, amount: number): void => {
  bodyOf(victim)!.attemptDamage({ source: null, sourcePlayer: 2, damageType: type, deathType: 'normal', amount, weapon: null });
};

describe('subdual', () => {
  it('one hit below the max health does not disable; the hit that reaches it does', () => {
    const w = cWorld();
    const t = w.spawn('fxc.SubdualTank', 1, 400, 400);
    hit(w, t, 'subdualVehicle', 100);
    expect(bodyOf(t)!.subdualDamage()).toBe(100);
    expect(subdued(t)).toBe(false);
    hit(w, t, 'subdualVehicle', 100);
    expect(subdued(t)).toBe(true);
    expect(bodyOf(t)!.health).toBe(200); // subdual never hurts the health
  });

  it('the pool is capped at 400, and a body with no cap cannot be subdued at all', () => {
    const w = cWorld();
    const t = w.spawn('fxc.SubdualTank', 1, 400, 400);
    hit(w, t, 'subdualVehicle', 900);
    expect(bodyOf(t)!.subdualDamage()).toBe(400);
    const plain = w.spawn('fxc.Tank', 1, 450, 400);
    hit(w, plain, 'subdualVehicle', 900);
    expect(subdued(plain)).toBe(false);
    expect(bodyOf(plain)!.subdualDamage()).toBe(0);
  });

  it('heals 50 every 30 ticks from the last hit: a pool of 400 frees the tank after 5 heals (tick 150: 150 < 200), and empties after 8 (240 ticks)', () => {
    const w = cWorld();
    const t = w.spawn('fxc.SubdualTank', 1, 400, 400);
    hit(w, t, 'subdualVehicle', 400);
    expect(subdued(t)).toBe(true);
    const t0 = w.world.tick;
    w.until(() => !subdued(t), 400);
    expect(w.world.tick - t0).toBe(150); // 400 -> 350 (30) 300 (60) 250 (90) 200 (120): still subdued at 200; 150 (150): free
    expect(bodyOf(t)!.subdualDamage()).toBe(150);
    w.until(() => bodyOf(t)!.subdualDamage() === 0, 400);
    expect(w.world.tick - t0).toBe(240);
  });

  it('another hit restarts the heal countdown', () => {
    const w = cWorld();
    const t = w.spawn('fxc.SubdualTank', 1, 400, 400);
    hit(w, t, 'subdualVehicle', 400);
    w.step(29);
    hit(w, t, 'subdualVehicle', 10); // 10 more at tick 29: the first heal moves to tick 59
    w.step(29);
    expect(bodyOf(t)!.subdualDamage()).toBe(400);
    w.step(1);
    expect(bodyOf(t)!.subdualDamage()).toBe(350);
  });

  it('the ECM\'s weapon subdues in two shots, through the real weapon path', () => {
    const w = cWorld();
    const ecm = w.spawn('fxc.Ecm', 2, 400, 400);
    const t = w.spawn('fxc.SubdualTank', 1, 480, 400);
    w.world.enqueue({ type: 'attackObject', player: 2, objects: [ecm.id], target: t.id });
    w.until(() => subdued(t), 200);
    expect(subdued(t)).toBe(true);
    expect(bodyOf(t)!.health).toBe(200);
  });

  it('a disabled (subdued) tank cannot be given commands that need it enabled: the order is refused or inert while the pool lasts', () => {
    const w = cWorld();
    const t = w.spawn('fxc.SubdualTank', 1, 400, 400);
    hit(w, t, 'subdualVehicle', 400);
    const x = t.pos.x;
    w.world.enqueue({ type: 'move', player: 1, objects: [t.id], to: { x: 600, y: 400 } });
    w.step(20);
    expect(t.pos.x).toBe(x);
  });
});

describe('status damage (faerie fire)', () => {
  it('marks the victim for the damage amount in milliseconds (5,000 ms = 150 ticks) and the mark gives attackers the target bonus', () => {
    const w = cWorld();
    const faerie = w.spawn('fxc.Faerie', 1, 400, 400);
    const gunner = w.spawn('fxc.Gunner', 1, 400, 440);
    const victim = w.spawn('fxc.Tank', 2, 470, 400);
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [faerie.id], target: victim.id });
    w.step(8);
    expect(((victim.status[0] ?? 0) !== 0) || ((victim.status[1] ?? 0) !== 0)).toBe(true);
    const t0 = w.world.tick;
    // the unmarked shot is 10, the marked one 20 (the weapon's own +100 percent bonus)
    const hp0 = bodyOf(victim)!.health;
    w.world.enqueue({ type: 'attackObject', player: 1, objects: [gunner.id], target: victim.id });
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [faerie.id] });
    w.until(() => bodyOf(victim)!.health < hp0, 20);
    expect(hp0 - bodyOf(victim)!.health).toBe(20);
    w.world.enqueue({ type: 'debug.kill', player: 1, objects: [gunner.id] });
    w.until(() => (victim.status[0] ?? 0) === 0 && (victim.status[1] ?? 0) === 0, 400);
    expect(w.world.tick - t0).toBeGreaterThan(100);
    expect(w.world.tick - t0).toBeLessThanOrEqual(150);
  });
});
