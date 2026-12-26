// A Spindle that changes owner while High-Draw is on (captured, or Overridden) drops the mode: the standard rifle is back, the old owner stops paying the 2 extra power and the new owner
// does not start paying it. The rule is `releaseEconomy` of `poweredWeaponMode`, run by the owner change before the switch (upkeep/poweredWeaponMode.ts). Real 2050 rules.
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { overridesOf, startOverride } from '../../src/combat/override';
import { poweredWeaponModeOf } from '../../src/upkeep/poweredWeaponMode';
import { u2050World } from '../fixtures/u2050';

const NULL_A = 2;
const NULL_B = 1;
const FRAY = 3;
const HIGH_DRAW = 'u2050.Ability_SpindleHighDraw';

/** Two Null Directive players (both pay upkeep), each with a Core and a Reactor; a Spindle of the first with High-Draw on. */
function setup() {
  const w = u2050World(11, undefined, 300, undefined, [
    { index: NULL_B, faction: 'u2050.FactionNullDirective', color: 1, money: 100000, relations: [{ with: NULL_A, relation: 'enemies' }, { with: FRAY, relation: 'enemies' }] },
    { index: FRAY, faction: 'u2050.FactionFray', color: 3, money: 100000, relations: [{ with: NULL_A, relation: 'enemies' }] },
    { index: NULL_A, faction: 'u2050.FactionNullDirective', color: 2, money: 100000 },
  ]);
  w.make('u2050.Core', NULL_A, 200, 200);
  w.make('u2050.Reactor', NULL_A, 200, 500);
  w.make('u2050.Core', NULL_B, 1400, 1400);
  w.make('u2050.Reactor', NULL_B, 1400, 1100);
  const spindle = w.make('u2050.Spindle', NULL_A, 600, 600);
  w.run(2);
  const draw = (p: number): number => w.world.players[p]!.energyConsumption;
  const off = { a: draw(NULL_A), b: draw(NULL_B) };
  w.world.enqueue({ type: 'specialPower', player: NULL_A, objects: [spindle.id], power: HIGH_DRAW } as never);
  w.run(2);
  expect(active(spindle), 'High-Draw switched on').toBe(true);
  expect(draw(NULL_A)).toBe(off.a + 2);
  // the Spindle's own upkeep, which moves with it (2 of the old owner's draw, apart from the High-Draw surcharge)
  return { w, spindle, draw, off };
}

const active = (o: SimObject): boolean => poweredWeaponModeOf(o)!.active();
const ownUpkeep = (o: SimObject): number => (o.template.components.find((c) => c.type === 'powerUpkeep')!.config as { draw: number }).draw;

describe('a Spindle that changes owner with High-Draw on', () => {
  it('captured: the mode is off, the old owner loses its whole draw and the new owner takes only the plain upkeep', () => {
    const { w, spindle, draw, off } = setup();
    expect(w.world.changeOwner(spindle, NULL_B, 'capture')).toBe(true);
    w.run(2);
    expect(spindle.owner).toBe(NULL_B);
    expect(active(spindle)).toBe(false);
    expect(draw(NULL_A)).toBe(off.a - ownUpkeep(spindle));
    expect(draw(NULL_B)).toBe(off.b + ownUpkeep(spindle));
  });

  it('Overridden: the mode is off for the new owner and stays off after the revert, with both grids square', () => {
    const { w, spindle, draw, off } = setup();
    expect(startOverride(w.world, spindle, NULL_B, 90)).toBe(true);
    w.run(2);
    expect(spindle.owner).toBe(NULL_B);
    expect(active(spindle)).toBe(false);
    expect(draw(NULL_A)).toBe(off.a - ownUpkeep(spindle));
    expect(draw(NULL_B)).toBe(off.b + ownUpkeep(spindle));
    w.run(120);
    expect(overridesOf(w.world)?.has(spindle.id)).toBe(false);
    expect(spindle.owner).toBe(NULL_A);
    expect(active(spindle)).toBe(false);
    expect(draw(NULL_A)).toBe(off.a);
    expect(draw(NULL_B)).toBe(off.b);
  });

  it('Overridden by a faction that runs no upkeep (Fray): the mode is off, nothing is drawn from Fray, and Fray cannot switch it on', () => {
    const { w, spindle, draw, off } = setup();
    const before = draw(FRAY);
    expect(startOverride(w.world, spindle, FRAY, 600)).toBe(true);
    w.run(2);
    expect(active(spindle)).toBe(false);
    expect(draw(FRAY)).toBe(before);
    expect(draw(NULL_A)).toBe(off.a - ownUpkeep(spindle));
    w.world.enqueue({ type: 'specialPower', player: FRAY, objects: [spindle.id], power: HIGH_DRAW } as never);
    w.run(2);
    expect(active(spindle)).toBe(false);
    expect(draw(FRAY)).toBe(before);
  });
});
