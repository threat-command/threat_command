// The Misfire Cannon's shell takes as long to land as the client draws it flying (solar.io, 2026-12-14: "It doesn't look like a cannon firing though yet"): the weapons fly no projectile object, the sim
// damages the target distance / projectileSpeed ticks after the shot, and the drawn shell crosses 9 units a tick (packages/client/src/fx/siegeShell.ts: 270 a second). At the old 3000 a second the
// blast landed 5 ticks after the shot at the far end of the range and units lost health 1.7 seconds before the drawn shell landed.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { setStatus } from '../../src/core/status';
import { u2050World } from '../fixtures/u2050';

const CANNON = 'u2050.obj.MisfireCannon';
const AT = { x: 1500, y: 1500 };
const DRAWN_UNITS_PER_TICK = 9;

/** Ticks from the cannon's first shot at a Warden standing `dist` away to the first damage that shot does to it. */
function flightTicks(dist: number): number {
  const g = u2050World(5, undefined, 300);
  g.make(CANNON, 0, AT.x, AT.y);
  const warden = g.make('u2050.Warden', 1, AT.x + dist, AT.y);
  const events: SimEvent[] = g.run(400);
  const shot = events.find((e) => e.type === 'weaponFired');
  const hit = events.find((e) => e.type === 'damaged' && e.victim === warden.id);
  expect(shot, 'the cannon fires').toBeDefined();
  expect(hit, 'the shell hurts the Warden').toBeDefined();
  return hit!.tick - shot!.tick;
}

describe('the cannon shell flies as long as the drawn one', () => {
  it('lands about 53 ticks after the shot at range 470, within a tick of the drawn shell\'s speed', () => {
    const ticks = flightTicks(470);
    expect(Math.abs(ticks - Math.ceil(470 / DRAWN_UNITS_PER_TICK))).toBeLessThanOrEqual(1);
  });

  it('lands in proportion at short range: 200 units takes about 23 ticks', () => {
    expect(Math.abs(flightTicks(200) - Math.ceil(200 / DRAWN_UNITS_PER_TICK))).toBeLessThanOrEqual(1);
  });
});

// the fire-time tick -> weaponDetonated tick: Math.ceil(distance3d(cannon.pos, victim.pos at the shot) / 9) ticks, 9 = projectileSpeed 270 a second / 30
interface Shot { fired: number; detonated: number; at: { x: number; y: number; z: number }; hurt: number; shotAt: { x: number; y: number; z: number } }
function shoot(dist: number, during?: (g: ReturnType<typeof u2050World>, victim: SimObject) => void): Shot & { events: SimEvent[] } {
  const g = u2050World(5, undefined, 300);
  g.make(CANNON, 0, AT.x, AT.y);
  const victim = g.make('u2050.Dart', 1, AT.x + dist, AT.y);
  let fired = -1;
  let shotAt = { x: 0, y: 0, z: 0 };
  const events: SimEvent[] = [];
  for (let t = 0; t < 400; t++) {
    const step = g.run(1);
    events.push(...step);
    if (fired < 0 && step.some((e) => e.type === 'weaponFired')) {
      fired = g.world.tick;
      shotAt = { ...victim.pos };
      during?.(g, victim);
    }
    if (step.some((e) => e.type === 'weaponDetonated')) break;
  }
  const det = events.find((e) => e.type === 'weaponDetonated') as Extract<SimEvent, { type: 'weaponDetonated' }>;
  const hurt = events.filter((e) => e.type === 'damaged' && e.victim === victim.id).reduce((s, e) => s + (e as Extract<SimEvent, { type: 'damaged' }>).amount, 0);
  return { fired, detonated: det.tick, at: det.pos, hurt, shotAt, events };
}

describe('when the shell lands, for the client', () => {
  it('lands ceil(distance / 9) ticks after weaponFired: 53 at 470, 23 at 200, and the blast is on the victim', () => {
    for (const [dist, ticks] of [[470, 53], [200, 23]] as const) {
      const s = shoot(dist);
      expect(s.detonated - s.fired, `${dist}`).toBe(ticks);
      expect(s.at.x).toBeCloseTo(AT.x + dist, 3);
      expect(s.hurt).toBe(120);
    }
  });

  it('follows a victim that drives on: the damage and the event are where it is when the shell lands, not where it stood at the shot', () => {
    const s = shoot(400, (g, victim) => g.world.enqueue({ type: 'move', player: 1, objects: [victim.id], to: { x: AT.x + 400, y: AT.y + 250 } } as never));
    expect(s.hurt).toBe(120);
    expect(Math.hypot(s.at.x - s.shotAt.x, s.at.y - s.shotAt.y)).toBeGreaterThan(40);
    expect(s.at.y).toBeGreaterThan(s.shotAt.y + 40);
  });

  it('lands on a victim that has left the range mid-flight: the shell is not recalled, the damage is dealt and the event is at the victim', () => {
    const s = shoot(470, (g, victim) => { victim.pos.x = AT.x + 900; });
    expect(s.hurt).toBe(120);
    expect(s.at.x).toBeCloseTo(AT.x + 900, 3);
  });

  it('with a victim gone (destroyed) before it lands, deals nothing and reports the point it stood at the shot', () => {
    const s = shoot(400, (g, victim) => g.world.destroy(victim.id));
    expect(s.hurt).toBe(0);
    expect(s.at.x).toBeCloseTo(AT.x + 400, 3);
    expect(s.detonated - s.fired).toBe(Math.ceil(400 / DRAWN_UNITS_PER_TICK));
  });

  it('with a victim carried into a transport before it lands, the shell lands where the carrier now is and hurts the carrier (the passenger inside takes nothing)', () => {
    const g = u2050World(5, undefined, 300);
    g.make(CANNON, 0, AT.x, AT.y);
    const warden = g.make('u2050.Warden', 1, AT.x + 400, AT.y);
    const dart = g.make('u2050.Dart', 1, AT.x + 410, AT.y + 10);
    let fired = false;
    const events: SimEvent[] = [];
    for (let t = 0; t < 120; t++) {
      const step = g.run(1);
      events.push(...step);
      if (!fired && step.some((e) => e.type === 'weaponFired')) { fired = true; g.world.enqueue({ type: 'enter', player: 1, objects: [warden.id], target: dart.id } as never); }
    }
    const det = events.find((e) => e.type === 'weaponDetonated') as Extract<SimEvent, { type: 'weaponDetonated' }>;
    const dmg = (id: number) => events.filter((e) => e.type === 'damaged' && e.victim === id).reduce((a, e) => a + (e as Extract<SimEvent, { type: 'damaged' }>).amount, 0);
    expect(events.filter((e) => e.type === 'contained').length).toBe(1);
    expect(det.pos.x).toBeCloseTo(dart.pos.x, 3);
    expect(det.pos.y).toBeCloseTo(dart.pos.y, 3);
    expect(det.pos.x).toBeGreaterThan(AT.x + 400);
    expect([dmg(warden.id), dmg(dart.id)]).toEqual([0, 120]);
  });
});

// what the event may tell: the live point only where the viewers it reaches can see the victim (ui/events.ts shows a blast to the firer's owner always, and to anyone whose vision is clear on the cell)
describe('the blast point does not give away a unit the viewer cannot see', () => {
  /** A Kiln-held (player 2) cannon fires at an Argent Dart (player 1) 400 away; the Dart drives on 120 units after the shot, and is stealthed then when `hide`. */
  function held(hide: boolean): { at: { x: number; y: number }; shotAt: { x: number; y: number }; hurt: number } {
    const g = u2050World(5, undefined, 300);
    g.make(CANNON, 2, AT.x, AT.y);
    g.make('u2050.Tinker', 2, AT.x + 250, AT.y); // a looker of the holder, so the Dart is in its sight when it fires
    const dart = g.make('u2050.Dart', 1, AT.x + 400, AT.y);
    let shotAt = { x: 0, y: 0 };
    let fired = false;
    const events: SimEvent[] = [];
    for (let t = 0; t < 200; t++) {
      const step = g.run(1);
      events.push(...step);
      if (!fired && step.some((e) => e.type === 'weaponFired')) {
        fired = true;
        shotAt = { x: dart.pos.x, y: dart.pos.y };
        dart.pos.y += 120;
        if (hide) setStatus(dart.status, 'stealthed');
      }
    }
    const det = events.find((e) => e.type === 'weaponDetonated') as Extract<SimEvent, { type: 'weaponDetonated' }>;
    const hurt = events.filter((e) => e.type === 'damaged' && e.victim === dart.id).reduce((s, e) => s + (e as Extract<SimEvent, { type: 'damaged' }>).amount, 0);
    expect(det, 'the shell lands').toBeDefined();
    return { at: det.pos, shotAt, hurt };
  }

  it('a victim the holder can see is reported where it is when the shell lands', () => {
    const r = held(false);
    expect(r.hurt).toBe(120);
    expect(r.at.y).toBeGreaterThan(r.shotAt.y + 60);
  });

  it('a victim that is stealthed to the holder at impact gets the point it stood at the shot, and still takes the damage', () => {
    const r = held(true);
    expect(r.hurt).toBe(120);
    expect(r.at.x).toBeCloseTo(r.shotAt.x, 3);
    expect(r.at.y).toBeCloseTo(r.shotAt.y, 3);
  });
});

