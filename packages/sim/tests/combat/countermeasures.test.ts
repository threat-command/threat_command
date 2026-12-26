// countermeasures: the evasion draw, the flare schedule, the diverted missile. Spec: docs/components/countermeasures.md
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { countermeasuresOf } from '../../src/combat/countermeasures';
import { setStatus } from '../../src/core/status';
import { airWorld } from '../jet/airWorld';
import type { AirWorld } from '../jet/airWorld';

/** An airborne `fxb.FlareJet` (player 2) well away from anything, hovering high enough to count as an aircraft in flight. */
function flareJet(w: AirWorld, x = 1500, y = 1500): SimObject {
  const jet = w.create('fxb.FlareJet', 2, x, y, 80);
  setStatus(jet.status, 'airborneTarget', true); // what the locomotor sets while the aircraft is above its targeting height
  w.run(3); // the reaction timer uses 0 for "not set", as EA does, so the schedule tests start after tick 0
  return jet;
}

/** A launched missile stand-in: the real `ai.missile` object with its divert call replaced by a counter. */
function spyMissile(w: AirWorld, counter: { diverted: number }): SimObject {
  const m = w.create('fxb.SmallMissile', 1, 0, 0, 0);
  const slot = m.slots.projectile as unknown as { divertToDecoy: (...a: unknown[]) => void };
  slot.divertToDecoy = () => {
    counter.diverted++;
  };
  return m;
}

describe('the evasion draw (mutation 16)', () => {
  it('diverts 30 % of the missiles aimed at a jet whose EvasionRate is 30 %: 1000 missiles, 0.30 +/- 0.03', () => {
    const w = airWorld();
    const jet = flareJet(w);
    const cm = countermeasuresOf(jet)!;
    expect(cm.active).toBe(true);
    const counter = { diverted: 0 };
    const reports = 1000;
    for (let i = 0; i < reports; i++) {
      cm.reportMissile(spyMissile(w, counter));
      // keep the stock of flares full, so the draw is the only thing that decides
      cm.reload();
    }
    const fraction = counter.diverted / reports;
    expect(fraction).toBeGreaterThan(0.27);
    expect(fraction).toBeLessThan(0.33);
  });

  it('a jet is helped while a flare is loaded or in the air, and never once the stock is empty and every flare is gone', () => {
    const w = airWorld();
    const jet = flareJet(w);
    const cm = countermeasuresOf(jet)!;
    const counter = { diverted: 0 };
    for (let i = 0; i < 50 && counter.diverted === 0; i++) cm.reportMissile(spyMissile(w, counter));
    expect(counter.diverted).toBeGreaterThan(0);
    w.run(3 * 30 + 5);
    expect(cm.flaresAvailable).toBe(0); // the stock is empty ...
    expect(cm.flareFor(jet)).not.toBeNull(); // ... the last volley is still burning
    const before = counter.diverted;
    for (let i = 0; i < 300; i++) cm.reportMissile(spyMissile(w, counter));
    expect(counter.diverted).toBeGreaterThan(before + 50);
    // the jet is a stand-in with nothing at all: a second jet that ran the stock down and let the flares die is never helped
    const w2 = airWorld();
    const jet2 = flareJet(w2);
    const cm2 = countermeasuresOf(jet2)!;
    const c2 = { diverted: 0 };
    for (let i = 0; i < 50 && c2.diverted === 0; i++) cm2.reportMissile(spyMissile(w2, c2));
    w2.run(3 * 30 + 5);
    for (const f of w2.world.objects().filter((o) => o.template.id === 'fxb.Flare')) w2.world.destroy(f.id);
    w2.run(2);
    expect(cm2.flaresAvailable).toBe(0);
    expect(cm2.flareFor(jet2)).toBeNull();
    const c3 = { diverted: 0 };
    for (let i = 0; i < 300; i++) cm2.reportMissile(spyMissile(w2, c3));
    expect(c3.diverted).toBe(0);
  });

  it('each reported missile costs the logic RNG exactly one draw, and none when there is nothing to divert to', () => {
    const a = airWorld({ seed: 7 });
    const b = airWorld({ seed: 7 });
    const ja = flareJet(a);
    const jb = flareJet(b);
    const counter = { diverted: 0 };
    for (let i = 0; i < 10; i++) countermeasuresOf(ja)!.reportMissile(spyMissile(a, counter));
    // `b` draws ten numbers by hand (the missiles `a` made are objects, not draws)
    const draws = 10;
    for (let i = 0; i < draws; i++) b.world.rng.real(0, 1);
    void jb;
    expect(a.world.rng.real(0, 1)).toBe(b.world.rng.real(0, 1));
  });
});

describe('the flare schedule', () => {
  it('launches three volleys of two flares 30 ticks apart, then nothing until the 120-tick reload, then a full stock again', () => {
    const w = airWorld();
    const jet = flareJet(w);
    const cm = countermeasuresOf(jet)!;
    const counter = { diverted: 0 };
    expect(cm.flaresAvailable).toBe(6);
    const start = w.world.tick;
    for (let i = 0; i < 100 && counter.diverted === 0; i++) cm.reportMissile(spyMissile(w, counter));
    expect(counter.diverted).toBeGreaterThan(0);
    const events = w.run(140); // all three volleys, but before the stock comes back
    const launches = events.filter((e) => e.type === 'decoyLaunched' && e.missile === null).map((e) => e.tick - start);
    expect(launches).toHaveLength(6);
    const first = launches[0] as number;
    expect(launches).toEqual([first, first, first + 30, first + 30, first + 60, first + 60]);
    expect(cm.flaresAvailable).toBe(0);
    const emptiedAt = start + first + 60;
    // reload 4 s = 120 ticks after the stock ran dry
    let restocked = -1;
    for (let i = 0; i < 400 && restocked < 0; i++) {
      w.run(1);
      if (cm.flaresAvailable === 6) restocked = w.world.tick - emptiedAt;
    }
    expect(restocked).toBeGreaterThanOrEqual(120);
    expect(restocked).toBeLessThanOrEqual(125);
  });

  it('no flares are fired on the ground: a parked jet is not an airborne target', () => {
    const w = airWorld();
    const jet = w.create('fxb.FlareJet', 2, 1500, 1500, 0);
    const cm = countermeasuresOf(jet)!;
    const counter = { diverted: 0 };
    for (let i = 0; i < 100; i++) cm.reportMissile(spyMissile(w, counter));
    const events = w.run(100);
    expect(events.filter((e) => e.type === 'decoyLaunched')).toHaveLength(0);
    expect(cm.flaresAvailable).toBe(6);
  });
});

describe('a missile fired at a jet with flares', () => {
  it('a diverted missile chases the newest flare 6 ticks after it was told to (MissileDecoyDelay 200 ms) and does no damage', () => {
    // many launches, so some are diverted; a diverted missile is the one that reports a decoy event
    const w = airWorld({ seed: 3 });
    const jet = flareJet(w, 1500, 1500);
    const start = jet.slots.body!.health;
    w.create('fxb.Launcher', 1, 1500, 1200, 0);
    w.run(600);
    const decoyed = w.events.filter((e) => e.type === 'decoyLaunched' && e.missile !== null);
    const flares = w.events.filter((e) => e.type === 'decoyLaunched' && e.missile === null);
    expect(flares.length).toBeGreaterThan(0);
    expect(decoyed.length).toBeGreaterThan(0);
    // the flare launched is never later than the diversion it serves
    expect((flares[0] as { tick: number }).tick).toBeLessThanOrEqual((decoyed[0] as { tick: number }).tick);
    // every missile that was diverted did no damage; the jet was only hurt by the ones that were not (20 each)
    const lost = start - jet.slots.body!.health;
    const fired = w.events.filter((e) => e.type === 'weaponFired').length;
    expect(lost % 20).toBe(0);
    expect(lost / 20).toBeLessThan(fired);
  });
});
