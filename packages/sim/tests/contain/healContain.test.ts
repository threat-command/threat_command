// container.heal (HealContain.cpp:62-100 on OpenContain) and autoFindHealing (AutoFindHealingUpdate.cpp, ActionManager::canGetHealedAt);
// docs/components/heal-contain.md, auto-find-healing.md. Fixture: a barracks of capacity 4 that heals over 2000 ms = 60 ticks and lets riders out at (430, 400) then
// walks them to (460, 400); a ranger has 120 health, so one tick of healing is 120 / 60 = 2.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { c6World } from '../fixtures/c6World';
import type { C6World } from '../fixtures/c6World';

const inside = (o: SimObject): boolean => o.containedBy !== null;

function setup(): { w: C6World; barracks: SimObject; ranger: SimObject } {
  const w = c6World();
  const barracks = w.make('fx.zC6.Barracks', 1, 400, 400);
  const ranger = w.make('fx.zC6.Squishy', 1, 460, 400);
  w.hit(ranger, 60, 'unresistable');
  return { w, barracks, ranger };
}

describe('container.heal', () => {
  it('HC1: a rider heals max / 60 a tick (2 for a ranger) and, at full health after the full time, comes out through the door (GEN-C-H1)', () => {
    const { w, barracks, ranger } = setup();
    expect(barracks.slots.contain!.add(ranger)).toBe(true);
    expect(inside(ranger)).toBe(true);
    w.step(10);
    expect(w.hp(ranger)).toBe(80); // 60 + 10 * 2
    w.step(20);
    expect(w.hp(ranger)).toBe(120); // full after 30 ticks, and it stays inside until the full time has passed
    expect(inside(ranger)).toBe(true);
    w.step(29);
    expect(inside(ranger)).toBe(true);
    w.step(1); // tick 60 after entering
    expect(inside(ranger)).toBe(false);
    expect(w.hp(ranger)).toBe(120);
    expect(ranger.pos.x).toBeGreaterThanOrEqual(430); // placed at the start of the exit path
  });

  it('HC2: a rider that goes out walks to the end of the exit path', () => {
    const { w, barracks, ranger } = setup();
    barracks.slots.contain!.add(ranger);
    w.step(61);
    w.step(60);
    expect(inside(ranger)).toBe(false);
    expect(Math.abs(ranger.pos.x - 460)).toBeLessThan(8); // it walked on from (430, 400) and stopped by the end of the path
    expect(Math.abs(ranger.pos.y - 400)).toBeLessThan(8);
  });

  it('HC3: the container takes allied infantry up to its capacity, and refuses enemies, tanks and a fifth rider', () => {
    const { w, barracks } = setup();
    const c = barracks.slots.contain!;
    const riders = [0, 1, 2, 3].map((i) => w.make('fx.zC6.Squishy', 1, 460, 420 + i * 10));
    for (const r of riders) expect(c.canContain(r)).toBe(true);
    for (const r of riders) expect(c.add(r)).toBe(true);
    const fifth = w.make('fx.zC6.Squishy', 1, 460, 380);
    expect(c.canContain(fifth)).toBe(false);
    expect(c.canContain(w.make('fx.zC6.Squishy', 2, 460, 360))).toBe(false); // an enemy
    expect(c.canContain(w.make('fx.zC6.Light', 1, 460, 340))).toBe(false); // not infantry
  });

  it('HC4: riders keep their entry times apart: each leaves 60 ticks after it went in', () => {
    const { w, barracks, ranger } = setup();
    const other = w.make('fx.zC6.Squishy', 1, 460, 420);
    barracks.slots.contain!.add(ranger);
    w.step(20);
    barracks.slots.contain!.add(other);
    w.step(40);
    expect(inside(ranger)).toBe(false);
    expect(inside(other)).toBe(true);
    w.step(20);
    expect(inside(other)).toBe(false);
  });

  it('HC5: a destroyed barracks lets the riders out', () => {
    const { w, barracks, ranger } = setup();
    barracks.slots.contain!.add(ranger);
    w.step(5);
    w.hit(barracks, 99999, 'unresistable');
    expect(inside(ranger)).toBe(false);
  });
});

describe('autoFindHealing', () => {
  /** A computer player's (player 2) damaged ranger at (300, 400) and its barracks at (500, 400). */
  function seeker(health: number, owner = 2): { w: C6World; ranger: SimObject; barracks: SimObject } {
    const w = c6World();
    const barracks = w.make('fx.zC6.Barracks', owner, 500, 400);
    const ranger = w.make('fx.zC6.Seeker', owner, 300, 400);
    w.hit(ranger, 120 - health, 'unresistable');
    return { w, ranger, barracks };
  }

  it('AF1: an idle computer-player ranger below 95 percent walks into the nearest barracks and is healed (GEN-C-F1)', () => {
    const { w, ranger, barracks } = seeker(50);
    w.step(200);
    expect(ranger.containedBy === barracks.id || w.hp(ranger) > 50).toBe(true);
    w.step(400);
    expect(w.hp(ranger)).toBe(120);
  });

  it('AF2: at or above 95 percent of max health (114 of 120 is not above) the unit stays put; one point more would not go either', () => {
    const above = seeker(115);
    above.w.step(60);
    expect(above.ranger.pos.x).toBe(300);
    const edge = seeker(114);
    edge.w.step(60);
    expect(edge.ranger.pos.x).toBeGreaterThan(300); // 114 is not above 114: it goes
  });

  it('AF3: a human player\'s units are left alone', () => {
    const { w, ranger } = seeker(50, 1);
    w.step(100);
    expect(ranger.pos.x).toBe(300);
  });

  it('AF4: nothing happens when no heal pad is within the scan range (400)', () => {
    const w = c6World();
    w.make('fx.zC6.Barracks', 2, 900, 400);
    const ranger = w.make('fx.zC6.Seeker', 2, 300, 400);
    w.hit(ranger, 70, 'unresistable');
    w.step(100);
    expect(ranger.pos.x).toBe(300);
  });

  it('AF5: an enemy barracks is not a place to get healed (canGetHealedAt wants allies)', () => {
    const w = c6World();
    w.make('fx.zC6.Barracks', 1, 500, 400);
    const ranger = w.make('fx.zC6.Seeker', 2, 300, 400);
    w.hit(ranger, 70, 'unresistable');
    w.step(100);
    expect(ranger.containedBy).toBeNull();
  });
});
