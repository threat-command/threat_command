// The Particle Uplink Cannon (EA ParticleUplinkCannonUpdate.cpp; docs/components/superweapons.md). The fixture's data (tests/fixtures/m6bA.ts) is the stock USA cannon's:
// BeginChargeTime 5000 ms = 150 ticks, RaiseAntennaTime 4667 = ceil(140.01) = 141, ReadyDelayTime 2000 = 60, TotalFiringTime 10000 = 300, WidthGrowTime 2000 = 60, BeamTravelTime
// 2500 = 75, DamagePerSecond 400, TotalDamagePulses 40, DamageRadiusScalar 3.4, the beam 26 wide, the power's ReloadTime 240000 ms = 7,200 ticks.
import { describe, expect, it } from 'vitest';
import { particleUplinkOf } from '../../src';
import { m6bAWorld } from '../fixtures/m6bAWorld';

describe('the cannon charges while its power recharges', () => {
  it('is ready 7,200 ticks after it is finished and goes through its stages a fixed time before that', () => {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    const handle = particleUplinkOf(tower)!;
    const slot = w.world.powers.slotsOf(tower)[0]!;
    expect(slot.readyTick()).toBe(7200);
    // ready 7,200; almost ready 60 earlier (7,140); the antenna rises 141 before that (6,999); charging starts 150 before that (6,849)
    const first = (status: string): number => {
      for (let i = w.world.tick; i < 7400; i++) {
        if (handle.status() === status) return w.world.tick;
        w.step(1);
      }
      return -1;
    };
    expect(handle.status()).toBe('idle');
    expect(first('charging')).toBe(6849);
    expect(first('preparing')).toBe(6999);
    expect(first('almostReady')).toBe(7140);
    expect(first('readyToFire')).toBe(7200);
    expect(slot.isReady()).toBe(true);
  });
});

describe('firing (a human: the beam stays where it was aimed)', () => {
  /** The cannon ready at tick 7200; the order is given for tick FIRE; a target 20 off the aim point and one 300 away. */
  function fire(source: 'player' | 'ai' = 'player', aim = { x: 1000, y: 1000 }) {
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    const near = w.spawn('fxa.Target', 2, aim.x + 20, aim.y);
    const far = w.spawn('fxa.Target', 2, aim.x + 300, aim.y);
    w.step(7300 - w.world.tick - 1);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [tower.id], power: 'fxa.PowerBeam', pos: aim }, source);
    w.step(1);
    return { w, tower, near, far, FIRE: w.world.tick };
  }

  it('the beam arrives 75 ticks after the order, gives 40 pulses of 100 over its 360 ticks, and the damage radius grows with its width', () => {
    const { w, tower, near, far, FIRE } = fire();
    expect(FIRE).toBe(7300);
    const handle = particleUplinkOf(tower)!;
    expect(handle.status()).toBe('firing');
    const slot = w.world.powers.slotsOf(tower)[0]!;
    // the power recharges at once (the fired event is the update module's `markSpecialPowerTriggered`): ready again 7,200 later
    expect(slot.readyTick()).toBe(FIRE + 7200);
    const radii: number[] = [];
    let pulses = handle.pulses();
    const pulseTicks: number[] = [];
    for (let i = 0; i < 520; i++) {
      w.step(1);
      if (handle.pulses() !== pulses) {
        pulses = handle.pulses();
        pulseTicks.push(w.world.tick - FIRE);
        radii.push(handle.damageRadius());
      }
    }
    // born at FIRE + 75; pulse k at birth + trunc(k x 360 / 40) = birth + 9 k: 40 of them
    expect(pulseTicks).toHaveLength(40);
    expect(pulseTicks[0]).toBe(75);
    expect(pulseTicks[1]).toBe(75 + 9);
    expect(pulseTicks[39]).toBe(75 + 351);
    // the first pulse has width 0 (the beam is born with it); then radius = 26 x 3.4 x (ticks since birth / 60) while it widens, the full 88.4 until it narrows, and
    // 88.4 x (1 - ticks since the narrowing began / 60) after (it begins 300 ticks after birth)
    expect(radii[0]).toBe(0);
    expect(radii[1]).toBeCloseTo(88.4 * (9 / 60), 6);
    expect(radii[20]).toBeCloseTo(88.4, 6);
    expect(radii[35]).toBeCloseTo(88.4 * (1 - (9 * 35 - 300) / 60), 6);
    // the target 20 from the aim point is inside the radius on pulses 2..38 (radius >= 20 needs a width of 0.2262: ticks since birth >= 13.6 widening, <= 46.4 into the narrowing):
    // 37 pulses of 100, half taken by the armour (particleBeam 50%): 1,850 of 100,000; the one 300 away is never touched
    const hp = (id: number): number => w.world.get(id)!.slots.body!.health;
    expect(hp(near.id)).toBe(100000 - 37 * 50);
    expect(hp(far.id)).toBe(100000);
    // the cannon is spent and packs up
    expect(handle.status()).toBe('packing');
  });

  it('a human drives the beam: it walks toward the override point at ManualDrivingSpeed (20 per second); a second click within 500 ms makes it 40', () => {
    const { w, tower } = fire();
    const handle = particleUplinkOf(tower)!;
    w.step(80); // the beam is born at +75
    expect(handle.target().x).toBeCloseTo(1000, 6);
    expect(handle.target().y).toBeCloseTo(1000, 6);
    handle.setOverridableDestination({ x: 1000, y: 1600 });
    // one click: the click before it was at tick 0 (a long time ago), so the slow speed: 20 per second = 20/30 per tick, here for 10 ticks
    w.step(10);
    expect(handle.target().x).toBeCloseTo(1000, 6);
    expect(handle.target().y - 1000).toBeCloseTo((20 / 30) * 10, 3);
    // a second click 10 ticks after the first is a double click (500 ms = 15 ticks): from then 40 per second = 40/30 per tick
    handle.setOverridableDestination({ x: 1000, y: 1600 });
    const y0 = handle.target().y;
    w.step(30);
    expect(handle.target().y - y0).toBeCloseTo((40 / 30) * 30, 3);
  });
});

describe('firing (the AI and scripts: EA\'s S curve)', () => {
  it('follows the sine swath across the target, rotated the way EA rotates it', () => {
    // building (300, 300); aim 700 along +x to (1000, 300): the aim vector is on the x axis. At a quarter of the beam's life (90 ticks after birth, birth at +75): the curve is at
    // cx = 0.25 x 200 - 100 = -50 along the line, and sin(-pi/2) x 50 = -50 across it: the point (700 - 50, -50) = (650, -50) from the building, 651.92 long. EA rotates it by the angle
    // between the aim vector and that vector (acos of 650 / 651.92 = 0.07678 rad), with the sign chosen by the aim's y >= 0: the point comes out at +50 across the line, not -50
    // (a mirror: kept as EA has it): (300 + 650, 300 + 50) = (950, 350).
    const w = m6bAWorld();
    const tower = w.spawn('fxa.BeamTower', 1, 300, 300);
    w.step(7300 - w.world.tick - 1);
    w.world.enqueue({ type: 'specialPower', player: 1, objects: [tower.id], power: 'fxa.PowerBeam', pos: { x: 1000, y: 300 } }, 'ai');
    w.step(1);
    const FIRE = w.world.tick;
    const handle = particleUplinkOf(tower)!;
    w.step(75 + 90 - 1); // the update of the tick FIRE + 165 computes the point; read it after that step
    w.step(1);
    expect(w.world.tick).toBe(FIRE + 165);
    const p = handle.target();
    expect(p.x).toBeCloseTo(950, 0);
    expect(p.y).toBeCloseTo(350, 0);
  });
});
