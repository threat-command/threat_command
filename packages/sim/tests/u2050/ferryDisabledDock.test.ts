// FI-6a: a Ferry that is disabled at a supply dock (a Static's jam, an EMP) leaves the dock queue. Before, it hovered there with its AI stopped for as long as the jam lasted and the
// other Ferries waited behind it: in the AI abilities match a Static jammed one for 5,500 ticks and the Argent income stopped at the first 60 credits left.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const ARGENT = 1;

function run(disable: boolean): { boxesB: number; docked: boolean } {
  const w = u2050World(3, undefined, 120);
  w.make('u2050.Depot', ARGENT, 40, 40);
  const dock = w.make('u2050.SupplyDock', 0, 90, 60);
  const a = w.make('u2050.Ferry', ARGENT, 70, 60, 50);
  const b = w.make('u2050.Ferry', ARGENT, 80, 80, 50);
  w.world.enqueue({ type: 'dock', player: ARGENT, objects: [a.id], target: dock.id });
  w.world.enqueue({ type: 'dock', player: ARGENT, objects: [b.id], target: dock.id });
  let docked = false;
  for (let i = 0; i < 1500 && !docked; i++) {
    for (const e of w.run(1)) if (e.type === 'docked' && e.docker === a.id) docked = true;
  }
  if (disable) w.world.setDisabled(a, 'emp', true);
  let boxesB = 0;
  for (let i = 0; i < 900; i++) for (const e of w.run(1)) if (e.type === 'boxGained' && e.truck === b.id) boxesB = Math.max(boxesB, e.boxes);
  return { boxesB, docked };
}

describe('a Ferry disabled at a supply dock', () => {
  it('lets the second Ferry take its boxes (the first one is let go from the dock)', () => {
    const r = run(true);
    expect(r.docked).toBe(true);
    expect(r.boxesB).toBeGreaterThanOrEqual(1);
  });
  it('control: with nobody disabled the first Ferry is the one that works and the second waits its turn but still loads', () => {
    const r = run(false);
    expect(r.docked).toBe(true);
    expect(r.boxesB).toBeGreaterThanOrEqual(1);
  });
});
