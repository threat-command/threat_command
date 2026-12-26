// The base shields the sim worker tells the client (docs/plans/base-shield.md C1 and C2): nothing on a fog-of-war map, so its tick message is unchanged; on an open map every standing
// shield with its kind for the person, and no one else's broken bits.
import { describe, expect, it } from 'vitest';
import { domeMarksOf, shieldMarksOf } from '../src/sim/shieldFacts';

type WorldStub = Parameters<typeof shieldMarksOf>[0];
const world = (mode: 'open' | 'shroud' | undefined, shields: { id: number; owner: number; cx: number; cy: number; r: number; broken: number }[]): WorldStub => ({
  content: { gameData: { vision: mode === undefined ? {} : { mode } } },
  vision: { shields: () => shields },
  relationship: (a: number, b: number) => (a === b || (a !== 2 && b !== 2) ? 'allies' : 'enemies'),
}) as unknown as WorldStub;

describe('shieldMarksOf', () => {
  it('is undefined on a map with the fog of war (Zero Hour states no mode; the 2050 game while the open map is switched off)', () => {
    expect(shieldMarksOf(world(undefined, [{ id: 9, owner: 2, cx: 1, cy: 1, r: 10, broken: 0 }]), 1)).toBeUndefined();
    expect(shieldMarksOf(world('shroud', [{ id: 9, owner: 2, cx: 1, cy: 1, r: 10, broken: 0 }]), 1)).toBeUndefined();
  });
  it('on an open map: own and allied shields are friends, an enemy one blurs unless the viewer has cleared it; the broken bits are not passed on', () => {
    const marks = shieldMarksOf(world('open', [
      { id: 5, owner: 1, cx: 44, cy: 41, r: 10, broken: 0 },
      { id: 6, owner: 3, cx: 20, cy: 20, r: 10, broken: 0 },
      { id: 7, owner: 2, cx: 15, cy: 19, r: 10, broken: 0b1000 },
      { id: 8, owner: 2, cx: 60, cy: 60, r: 10, broken: 0b10 },
    ]), 1);
    expect(marks).toEqual([
      { cx: 44, cy: 41, r: 10, owner: 1, kind: 'friend' },
      { cx: 20, cy: 20, r: 10, owner: 3, kind: 'friend' },
      { cx: 15, cy: 19, r: 10, owner: 2, kind: 'enemy' },
      { cx: 60, cy: 60, r: 10, owner: 2, kind: 'cleared' },
    ]);
  });
  it('an open map with no shield yet still says so (an empty list, not undefined)', () => {
    expect(shieldMarksOf(world('open', []), 1)).toEqual([]);
  });
});

describe('domeMarksOf', () => {
  type DomeStub = Parameters<typeof domeMarksOf>[0];
  const dome = (id: number, owner: number, x: number): { id: number; owner: number; x: number; y: number; radius: number; charge: number } => ({ id, owner, x, y: 50, radius: 110, charge: 0.5 });
  const stub = (domes: ReturnType<typeof dome>[] | undefined, visible: number[]): DomeStub => ({
    vision: { ...(domes === undefined ? {} : { domes: () => domes }), sightOf: (_v: number, o: { id: number }) => (visible.includes(o.id) ? 'visible' : 'obscured') },
    get: (id: number) => ({ id }),
  }) as unknown as DomeStub;

  it('is undefined when no dome stands (the tick message of every other game is unchanged), including a stand-in service with no domes()', () => {
    expect(domeMarksOf(stub([], []), 1)).toBeUndefined();
    expect(domeMarksOf(stub(undefined, []), 1)).toBeUndefined();
  });
  it('passes the dome as it stands: the person\'s own always, another player\'s only while its carrier is seen, in carrier id order', () => {
    const marks = domeMarksOf(stub([dome(4, 1, 400), dome(7, 2, 700), dome(9, 2, 900)], [9]), 1);
    expect(marks).toEqual([
      { id: 4, owner: 1, x: 400, y: 50, radius: 110, charge: 0.5 },
      { id: 9, owner: 2, x: 900, y: 50, radius: 110, charge: 0.5 },
    ]);
  });
});
