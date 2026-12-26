// The Fray pass, item 2: the Rattler is a cheap fast raider and the Magpie a dearer brawler (solar.io, card C3 star: "Rattler becomes a 450 to 500 fast raider; Magpie an 800 brawler"; the Magpie is $880 because the originality check refuses a price within 10% of the Marauder's $800). Expected values are
// written out by hand. Measured on the committed rules: 1,000 units of flat ground take a Rattler 418 ticks (13.9 s; 518 ticks before, 17.3 s) and a Bandit 431 ticks (14.4 s); a Magpie against
// a Ram (Kiln, 630, 415 health) on flat ground, both ordered to fire, loses and leaves the Ram 5 health (at 375 health it won with 16 of 400 left; 93 before the Kiln balance Ram cannon 24 to 30; 18 of 325 before the Magpie pass).
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';
import type { U2050World } from '../fixtures/u2050';

const FRAY = 3;
const KILN = 2;

/** The tick a unit sent 1,000 units east on flat ground arrives. */
function thousand(template: string): number {
  const g = u2050World(1);
  const o = g.make(template, FRAY, 200, 500);
  g.world.enqueue({ type: 'move', player: FRAY, objects: [o.id], to: { x: 1200, y: 500 } } as never);
  expect(g.until(() => o.pos.x >= 1195, 3000)).toBe(true);
  return g.world.tick;
}

function duel(a: string, b: string): { a: number; b: number; ticks: number } {
  const g: U2050World = u2050World(1);
  const x = g.make(a, FRAY, 500, 500);
  const y = g.make(b, KILN, 640, 500);
  g.world.enqueue({ type: 'attackObject', player: FRAY, objects: [x.id], target: y.id } as never);
  g.world.enqueue({ type: 'attackObject', player: KILN, objects: [y.id], target: x.id } as never);
  g.until(() => (x.slots.body?.health ?? 0) <= 0 || (y.slots.body?.health ?? 0) <= 0, 3000);
  return { a: Math.round(x.slots.body?.health ?? 0), b: Math.round(y.slots.body?.health ?? 0), ticks: g.world.tick };
}

describe('the Rattler, a fast raider', () => {
  it('costs 475, has 220 health and builds in 6 seconds', () => {
    const g = u2050World(1);
    const t = g.world.content.template('u2050.Rattler')!;
    expect(t.cost.money).toBe(475);
    expect(t.cost.buildTimeSec).toBe(6);
    expect(g.make('u2050.Rattler', FRAY, 300, 300).slots.body?.maxHealth).toBe(220);
  });

  it('covers 1,000 units in at most 420 ticks (a Rattler was 518 before), and no later than a Bandit', () => {
    const rattler = thousand('u2050.Rattler');
    expect(rattler).toBeLessThanOrEqual(420);
    expect(rattler).toBeLessThanOrEqual(thousand('u2050.Bandit'));
  });

  it('keeps its gun: alone against a Ram it still loses and leaves the Ram at 260 of 415', () => {
    // the Ram has 415 health (375 before the Kiln +10%), so it keeps 40 more
    const r = duel('u2050.Rattler', 'u2050.Ram');
    expect(r.a).toBe(0);
    expect(r.b).toBe(260);
  });
});

describe('the Magpie, a brawler', () => {
  it('costs 880 and has 400 health', () => {
    const g = u2050World(1);
    expect(g.world.content.template('u2050.Magpie')!.cost.money).toBe(880);
    expect(g.make('u2050.Magpie', FRAY, 300, 300).slots.body?.maxHealth).toBe(400);
  });

  it('keeps its speed: 1,000 units take 600 ticks', () => {
    expect(thousand('u2050.Magpie')).toBe(600);
  });

  it('loses to a Ram one on one since the Kiln +10% health (it won with 16 left at 375): the Ram keeps 5 of 415', () => {
    const r = duel('u2050.Magpie', 'u2050.Ram');
    expect(r.a).toBe(0);
    expect(r.b).toBe(5);
  });
});
