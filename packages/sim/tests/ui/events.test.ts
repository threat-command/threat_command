// The events a viewer may be told (docs/components/vision.md "Events"): nothing may name an enemy object the viewer cannot see.
import { describe, expect, it } from 'vitest';
import type { SimEvent } from '../../src';
import { eventVisibleTo, eventsForViewer } from '../../src';
import { setStatus } from '../../src/core/status';
import { skirmishWorld } from '../fixtures/skirmishDWorld';

const T = 1;
function setup() {
  const sw = skirmishWorld();
  const mine = sw.create('fx.Scout', 1, 500, 500);
  const seen = sw.create('fx.Blind', 2, 620, 500);
  const dark = sw.create('fx.Blind', 2, 1100, 1100);
  sw.step(2);
  const w = sw.world;
  return { w, mine, seen, dark };
}

const fired = (source: number, target: number): SimEvent => ({ type: 'weaponFired', tick: T, source, slot: 'primary', weapon: 'w', barrel: 0, target: { kind: 'object', id: target } as never });

describe('eventsForViewer', () => {
  it('marks a hit on the viewer\'s object by a stealthed, undetected enemy, and no other', () => {
    const { w, mine, seen } = setup();
    const hit: SimEvent = { type: 'damaged', tick: T, victim: mine.id, source: seen.id, amount: 5, damageType: 'x' };
    expect(eventsForViewer(w, 1, [hit])[0]).not.toHaveProperty('hiddenSource');
    setStatus(seen.status, 'stealthed');
    expect(eventsForViewer(w, 1, [hit])[0]).toMatchObject({ hiddenSource: true });
    setStatus(seen.status, 'detected');
    expect(eventsForViewer(w, 1, [hit])[0]).not.toHaveProperty('hiddenSource');
  });

  it('keeps events about the viewer\'s own and visible objects and drops those about hidden enemies', () => {
    const { w, mine, seen, dark } = setup();
    const events: SimEvent[] = [
      fired(mine.id, seen.id),
      fired(seen.id, mine.id),
      fired(dark.id, mine.id),
      { type: 'objectCreated', tick: T, id: dark.id, template: 'fx.Blind', owner: 2 },
      { type: 'objectDied', tick: T, victim: dark.id, killer: null, deathType: 'normal' },
      { type: 'damaged', tick: T, victim: seen.id, source: mine.id, amount: 5, damageType: 'x' },
    ];
    const kept = eventsForViewer(w, 1, events);
    expect(kept).toEqual([events[0], events[1], events[5]]);
    // the other side hears about its own hidden unit, not about the viewer's scout firing
    expect(eventsForViewer(w, 2, [events[0]]).length).toBe(0);
    expect(eventsForViewer(w, 2, [events[3], events[4]]).length).toBe(2);
  });

  it('an object already gone: told when the viewer knew it, or when no list of known ids is given; dropped when it never did', () => {
    const { w } = setup();
    const gone: SimEvent = { type: 'objectDied', tick: T, victim: 99999, killer: null, deathType: 'normal' };
    expect(eventVisibleTo(w, 1, gone)).toBe(true);
    expect(eventVisibleTo(w, 1, gone, { known: new Set([99999]) })).toBe(true);
    expect(eventVisibleTo(w, 1, gone, { known: new Set([1, 2]) })).toBe(false);
    expect(eventVisibleTo(w, 1, { type: 'objectDestroyed', tick: T, id: 99999 }, { known: new Set() })).toBe(false);
  });

  it('one player\'s economy is that player\'s alone; defeat and game over are for everyone', () => {
    const { w } = setup();
    const money: SimEvent = { type: 'moneyChanged', tick: T, player: 2, delta: 5, balance: 5, reason: 'supply' };
    expect(eventVisibleTo(w, 1, money)).toBe(false);
    expect(eventVisibleTo(w, 2, money)).toBe(true);
    expect(eventVisibleTo(w, 1, { type: 'playerDefeated', tick: T, player: 2 })).toBe(true);
    expect(eventVisibleTo(w, 1, { type: 'gameOver', tick: T, winners: [1] })).toBe(true);
  });

  it('the AI\'s decisions and the diagnostics are for QA only', () => {
    const { w } = setup();
    const ai: SimEvent = { type: 'aiScript', tick: T, player: 2, script: 's' };
    expect(eventVisibleTo(w, 1, ai)).toBe(false);
    expect(eventVisibleTo(w, 1, ai, { includeAi: true })).toBe(true);
    expect(eventVisibleTo(w, 1, { type: 'unportedComponent', tick: T, componentType: 'x', template: 'fx.Blind' })).toBe(false);
  });

  it('scenery cleared for a new structure is told only where the viewer can see the ground', () => {
    const { w } = setup();
    const at = (x: number, y: number): SimEvent => ({ type: 'clearedForConstruction', tick: T, footprint: { center: { x, y }, yaw: 0, template: 'fx.Hq' } });
    expect(eventVisibleTo(w, 1, at(500, 500))).toBe(true);
    expect(eventVisibleTo(w, 1, at(1100, 1100))).toBe(false);
  });
});
