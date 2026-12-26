// Kiln Levy and Ram crowd bonus (docs/components/crowd.md) on the real 2050 rules: the `crowd` component turns on `crowd1` / `crowd2` by the count of the unit's own kind within 60, and the weapon bonus table turns
// them into 10 and 25 percent damage. The duels run the same fight on the shipped rules and on a copy with the component taken off the Levy and the Ram.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { weaponsOf } from '../../src/combat/slots';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 1;
const ARGENT = 2;
const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionKiln', color: 1, money: 0, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'u2050.FactionArgent', color: 2, money: 0 },
];

const noCrowd = (f: RulesFiles): void => {
  for (const o of f['objects']!.entries as { id: string; components: { type: string }[] }[]) o.components = o.components.filter((c) => c.type !== 'crowd');
};
const world = (strip: boolean): U2050World => u2050World(1, strip ? noCrowd : undefined, 300, undefined, PLAYERS);
const alive = (g: U2050World, os: SimObject[]): number => os.filter((o) => g.world.get(o.id) !== undefined && (g.world.get(o.id)!.slots.body?.health ?? 0) > 0).length;
const conditions = (o: SimObject): string => (weaponsOf(o)?.bonusConditions() ?? []).filter((c) => c.startsWith('crowd')).join(',');

/** `n` of one template in a tight block at x, y (spacing 8, inside 60 of each other). */
const block = (g: U2050World, template: string, owner: number, n: number, x: number, y: number): SimObject[] =>
  Array.from({ length: n }, (_, i) => g.make(template, owner, x, y + 8 * i));

interface Duel { ticks: number; kilnLeft: number; foeLeft: number }
function duel(strip: boolean, kiln: string, nKiln: number, foe: string, nFoe: number): Duel {
  const g = world(strip);
  const a = block(g, kiln, KILN, nKiln, 100, 100);
  const b = block(g, foe, ARGENT, nFoe, 170, 100);
  g.until(() => alive(g, a) === 0 || alive(g, b) === 0, 3000);
  return { ticks: g.world.tick, kilnLeft: alive(g, a), foeLeft: alive(g, b) };
}

describe('crowd (the Levy and the Ram)', () => {
  it('turns the steps on by the count of its own kind within 60: a Levy needs 3 others for crowd1 and 6 for crowd2', () => {
    const g = world(false);
    const levies = block(g, 'u2050.Levy', KILN, 7, 500, 500);
    const alone = g.make('u2050.Levy', KILN, 900, 900);
    const ram = g.make('u2050.Ram', KILN, 505, 500); // a Ram does not count as a Levy
    g.run(40);
    expect(conditions(levies[0]!)).toBe('crowd2'); // 6 others
    expect(conditions(alone)).toBe('');
    expect(conditions(ram)).toBe('');
    g.world.enqueue({ type: 'debug.kill', player: KILN, objects: [levies[5]!.id, levies[6]!.id] });
    g.run(40);
    expect(conditions(levies[0]!)).toBe('crowd1'); // 4 others
  });

  it('6 Levies against 4 Wardens: the crowd bonus ends the fight sooner (277 ticks against 307) with one more Levy alive (5 against 4)', () => {
    const on = duel(false, 'u2050.Levy', 6, 'u2050.Warden', 4);
    const off = duel(true, 'u2050.Levy', 6, 'u2050.Warden', 4);
    expect(on).toEqual({ ticks: 277, kilnLeft: 5, foeLeft: 0 });
    expect(off).toEqual({ ticks: 307, kilnLeft: 4, foeLeft: 0 });
  });

  it('5 Rams against 4 Sabres: with the bonus the Rams win in 306 ticks with 5 left; without it they still win, in 357 with 3 left (at 24 damage a shot they lost in 492 with 1 Sabre standing)', () => {
    expect(duel(false, 'u2050.Ram', 5, 'u2050.Sabre', 4)).toEqual({ ticks: 306, kilnLeft: 5, foeLeft: 0 });
    expect(duel(true, 'u2050.Ram', 5, 'u2050.Sabre', 4)).toEqual({ ticks: 357, kilnLeft: 3, foeLeft: 0 });
  });

  it('a lone Levy against a lone Warden fights exactly the same with and without the component', () => {
    expect(duel(false, 'u2050.Levy', 1, 'u2050.Warden', 1)).toEqual(duel(true, 'u2050.Levy', 1, 'u2050.Warden', 1));
  });
});
