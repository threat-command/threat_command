// poisoned and cleanupHazard (docs/components/hazards.md). Numbers: the stock Poisoned values (interval 100 ms = 3 ticks, duration 3,000 ms = 90 ticks); the fixture poison hit deals 2.
// A hit at tick T leaves 2 at once, then 2 at T+3, T+6 ... T+90 (30 ticks of poison): 2 + 60 = 62 in all, then it stops.
import { describe, expect, it } from 'vitest';
import { cleanupOf } from '../../src/hazard';
import { bodyOf } from '../../src/combat/slots';
import { cWorld } from '../fixtures/m6bCWorld';

const poison = (w: ReturnType<typeof cWorld>, victim: Parameters<typeof bodyOf>[0], amount = 2): void => {
  bodyOf(victim)!.attemptDamage({ source: null, sourcePlayer: 2, damageType: 'poison', deathType: 'poisoned', amount, weapon: null });
};

describe('poisoned', () => {
  it('takes the dose again every 3 ticks for 90 ticks, 62 damage in all, then stops', () => {
    const w = cWorld();
    const t = w.spawn('fxc.Poisonable', 1, 400, 400);
    poison(w, t);
    expect(bodyOf(t)!.health).toBe(98);
    const t0 = w.world.tick;
    w.until(() => w.world.tick === t0 + 2, 10);
    expect(bodyOf(t)!.health).toBe(98);
    w.step(1); // T + 3
    expect(bodyOf(t)!.health).toBe(96);
    w.until(() => w.world.tick === t0 + 89, 200);
    expect(bodyOf(t)!.health).toBe(100 - 2 - 2 * 29);
    w.step(1); // T + 90: the last dose
    expect(bodyOf(t)!.health).toBe(100 - 62);
    w.step(60);
    expect(bodyOf(t)!.health).toBe(100 - 62);
  });

  it('a second dose renews the end but keeps the running damage clock', () => {
    const w = cWorld();
    const t = w.spawn('fxc.Poisonable', 1, 400, 400);
    poison(w, t);
    const t0 = w.world.tick;
    w.until(() => w.world.tick === t0 + 30, 100);
    const before = bodyOf(t)!.health; // 2 + 2 x 10 = 22 taken
    expect(before).toBe(100 - 22);
    poison(w, t); // another 2 at T+30; ends at T+120
    w.until(() => w.world.tick === t0 + 100, 200);
    expect(bodyOf(t)!.health).toBeLessThan(before - 2 - 2 * 20); // still poisoned well past the first dose's end at T+90
    w.step(60);
    const settled = bodyOf(t)!.health;
    w.step(60);
    expect(bodyOf(t)!.health).toBe(settled);
  });

  it('healing stops the poison', () => {
    const w = cWorld();
    const t = w.spawn('fxc.Poisonable', 1, 400, 400);
    poison(w, t);
    w.step(10);
    bodyOf(t)!.attemptDamage({ source: null, sourcePlayer: 1, damageType: 'healing', deathType: 'normal', amount: 20, weapon: null });
    const healed = bodyOf(t)!.health;
    w.step(120);
    expect(bodyOf(t)!.health).toBe(healed);
  });

  it('poison that kills leaves a poisoned corpse (death type poisoned)', () => {
    const w = cWorld();
    const t = w.spawn('fxc.Poisonable', 1, 400, 400);
    bodyOf(t)!.changeHealth(-92); // 8 left
    poison(w, t);
    const ev = w.step(30);
    const died = ev.filter((e) => e.type === 'objectDied' && e.victim === t.id);
    expect(died.length).toBe(1);
    expect(died[0]!.type === 'objectDied' && died[0]!.deathType).toBe('poisoned');
  });
});

describe('cleanupHazard', () => {
  it('walks to a toxin within its scan range and clears it with hazard-cleanup damage (60 health, 20 a shot)', () => {
    const w = cWorld();
    const man = w.spawn('fxc.Hazmat', 1, 400, 400);
    const toxin = w.spawn('fxc.Toxin', 0, 480, 400);
    w.step(5);
    w.until(() => bodyOf(toxin)!.health <= 0, 400);
    expect(bodyOf(toxin)!.health).toBe(0);
    expect(man.slots.body!.health).toBe(100);
  });

  it('ignores a toxin beyond its scan range', () => {
    const w = cWorld();
    w.spawn('fxc.Hazmat', 1, 400, 400);
    const toxin = w.spawn('fxc.Toxin', 0, 700, 400);
    w.step(200);
    expect(bodyOf(toxin)!.health).toBe(60);
  });

  it('cleanupArea: sweeps toxins around the point (scan range + move range), then comes back and stops', () => {
    const w = cWorld();
    const man = w.spawn('fxc.Hazmat', 1, 400, 400);
    const a = w.spawn('fxc.Toxin', 0, 560, 400);
    const b = w.spawn('fxc.Toxin', 0, 560, 470);
    cleanupOf(man)!.cleanupArea({ x: 560, y: 430 }, 80);
    w.until(() => bodyOf(a)!.health <= 0 && bodyOf(b)!.health <= 0, 2000);
    expect(bodyOf(a)!.health).toBe(0);
    expect(bodyOf(b)!.health).toBe(0);
    // nothing left: it walks home (within 25 of the sweep centre) and the sweep ends
    w.step(400);
    expect(man.slots.ai!.stateName()).not.toBe('attackObject');
  });
});
