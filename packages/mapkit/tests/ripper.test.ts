// WP2 of docs/plans/null-directive-completion.md: the Ripper (a melee unit) never hit anything in the unit duels (252 of 252 no contest).
// Cause: an attack-moving or idle unit looks for targets whose CENTRE is within its weapon's effective range (combat/targeting.ts), and two ground
// units never stand closer than MIN_SEPARATION (16) centre to centre, so a blade of range 6 (effective 3.5) could never find anything.
import { describe, expect, it } from 'vitest';
import { playDuel } from '../cli/balance/duel';
import type { DuelSpec } from '../cli/balance/duel';

const spec = (a: string, b: string, over: Partial<DuelSpec> = {}): DuelSpec => ({ a: `u2050.${a}`, b: `u2050.${b}`, budget: 3000, simSeed: 1, seconds: 180, ...over });

describe('Ripper in the duels', () => {
  it.each(['Levy', 'Partisan', 'Stalker'])('hurts %s infantry from both ends of the arena', (enemy) => {
    const west = playDuel(spec('Ripper', enemy));
    const east = playDuel(spec(enemy, 'Ripper'));
    expect(west.how).not.toBe('noContest');
    expect(west.damageA).toBeGreaterThan(0);
    expect(east.how).not.toBe('noContest');
    expect(east.damageB).toBeGreaterThan(0);
  });
});
