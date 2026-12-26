// The Breaker's harpoon pin (FI-6b-3, `Locomotor.pinSpeed`) against the Ram's charge (FI-6b-5, `Locomotor.setSpeedFactor`), on the real 2050 content and a fixed layout: the charge doubles the top
// speed before the caps, the pin is a cap of its own, so a pinned Ram that charges does not move. The control run (the same charge, no pin) shows the Ram would have driven the distance.
//
// Layout: the Breaker (Kiln, player 2) at (600, 500), the Ram (Argent, player 1) 145 east of it, in the harpoon's reach (175). The Ram is ordered 400 north; a charge lasts 90 ticks, a pin 240.
import { describe, expect, it } from 'vitest';
import type { PowerSlot, SimObject } from '../../src';
import { RamCharge } from '../../src/combat/ramCharge';
import { tethersOf } from '../../src/combat/tether';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;
const KILN = 2;
const HARPOON = 'u2050.Ability_BreakerHarpoon';
type W = ReturnType<typeof u2050World>;

const moved = (o: SimObject, from: { x: number; y: number }): number => Math.hypot(o.pos.x - from.x, o.pos.y - from.y);
const charge = (o: SimObject): RamCharge => o.components.find((c): c is RamCharge => c instanceof RamCharge)!;

/** Builds the layout, optionally pins the Ram, presses its charge, orders it north and runs 80 ticks of the 90-tick charge. */
const run = (pin: boolean): { ram: SimObject; start: { x: number; y: number }; w: W } => {
  const w = u2050World(21);
  const breaker = w.make('u2050.Breaker', KILN, 600, 500);
  const ram = w.make('u2050.Ram', ARGENT, 745, 500);
  w.run(5);
  if (pin) {
    for (const s of w.world.powers.slotsOf(breaker) as PowerSlot[]) if (s.def.id === HARPOON) s.setReadyTick(w.world.tick);
    w.world.enqueue({ type: 'specialPower', player: KILN, objects: [breaker.id], power: HARPOON, target: ram.id } as never);
    w.run(2);
    expect(tethersOf(w.world)?.of(ram.id)?.mode).toBe('pin');
  }
  const start = { x: ram.pos.x, y: ram.pos.y };
  expect(charge(ram).initiate('u2050.Ability_RamCharge', {} as never)).toBe(true);
  w.world.enqueue({ type: 'move', player: ARGENT, objects: [ram.id], to: { x: 745, y: 100 } } as never);
  w.run(80);
  expect(charge(ram).charging()).toBe(true);
  return { ram, start, w };
};

describe('a pinned Ram that charges', () => {
  it('stays within 3 units of where the pin took it for the whole charge', () => {
    const { ram, start } = run(true);
    expect(moved(ram, start)).toBeLessThan(3);
  });

  it('control: the same charge without the pin drives well over 40 units in the same ticks', () => {
    const { ram, start } = run(false);
    expect(moved(ram, start)).toBeGreaterThan(40);
  });
});
