// The empty-firebase rule (EA Weapon.cpp:600-638, contain/garrison/estimate.ts) zeroes a sniper's estimate against a structure whose container is empty. A 2050 HQ's hacker slots
// (`container.hackers`) are not a firebase: a Null Directive sniper army must still be able to shoot an emptied Kiln Command Bunker, or the game stalls on it (KvND timeouts,
// 2026-12-09: 16 Spindles parked beside the last Kiln building for eleven minutes). Built on the shipped 2050 rules.
import { describe, expect, it } from 'vitest';
import { u2050World } from '../fixtures/u2050';

const KILN = 1;
const ND = 2;

describe('a sniper against an HQ with empty hacker slots', () => {
  it('a Spindle can choose its rifle against an empty Command Bunker, and its shots hurt it', () => {
    const g = u2050World(1, undefined, 300);
    const bunker = g.make('u2050.CommandBunker', KILN, 1500, 1500);
    const spindle = g.make('u2050.Spindle', ND, 1500, 1700);
    g.run(2);
    expect(bunker.slots.contain?.used()).toBe(0); // the hacker slots are empty
    expect(spindle.slots.weapons?.chooseFor({ kind: 'object', id: bunker.id })).toBe('primary');
    const before = bunker.slots.body!.health;
    g.world.enqueue({ type: 'attackObject', player: ND, objects: [spindle.id], target: bunker.id });
    g.run(30 * 8);
    expect(bunker.slots.body!.health).toBeLessThan(before);
  });
});
