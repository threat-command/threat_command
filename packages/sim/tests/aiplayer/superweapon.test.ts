// `computeSuperweaponTarget` with EA's quirks as written (Milestone 6b WP-D, decision M6b-S1; mutation 22: a search without the quirks, with a true 2-D refinement, fails the vectors
// below). The expected positions are the output of an independent float32 reference of AIPlayer.cpp:1144-1383 (a throwaway script written from the C++, not from this port), run on the
// object sets here; each radius is read in all four grid directions the one random draw can pick, and the cases are chosen so the directions disagree where the quirks bite.
import { describe, expect, it } from 'vitest';
import type { ObjectView, SpecialPowerDef } from '../../src';
import { computeSuperweaponTarget, playerStructureBounds, superweaponValue } from '../../src/aiplayer/superweapon';
import type { AiPlayer } from '../../src/aiplayer/player';

type Spec = readonly [x: number, y: number, cost: number, kinds: readonly string[]];

function fakeAi(objs: readonly Spec[], direction: number, extent = { lo: { x: 0, y: 0 }, hi: { x: 1200, y: 1000 } }): AiPlayer {
  const views = objs.map(([x, y, cost, kinds], i) => ({
    id: i + 1, owner: 2, pos: { x, y, z: 0 }, status: new Uint32Array(4), disabled: new Uint32Array(2), slots: {},
    template: { id: `t${i}`, kinds, cost: { money: cost } },
  }) as unknown as ObjectView);
  return {
    player: 1, rng: { int: () => direction }, tv: { mine: [], byPlayer: new Map() },
    w: { map: { extent }, objects: () => views, queries: { calcCostToBuild: (_p: number, t: { cost: { money: number } }) => t.cost.money } },
  } as unknown as AiPlayer;
}
const power = (over: Partial<SpecialPowerDef> = {}): SpecialPowerDef => ({ id: 'zh.P', power: 'strike', reloadTicks: 1, requiredScience: null, publicTimer: false, sharedSynced: false, detectionTicks: 0, viewObjectTicks: 0, viewObjectRange: 0, radiusCursorRadius: 100, shortcut: true, ...over });

const BASE: readonly Spec[] = [
  [400, 300, 1000, ['structure', 'commandCenter']],
  [460, 330, 800, ['structure']],
  [700, 340, 500, ['structure']],
  [430, 500, 300, ['structure']],
  [520, 520, 600, ['vehicle']],
  [900, 700, 2000, ['structure', 'fsSuperweapon']],
];
const at = (r: number, d: number, objs: readonly Spec[] = BASE) => {
  const t = computeSuperweaponTarget(fakeAi(objs, d), power(), 2, r);
  return [t.found, t.pos.x, t.pos.y];
};

describe('computeSuperweaponTarget (AIPlayer.cpp:1144-1290)', () => {
  it('radius 100: the same spot from every grid direction', () => {
    for (const d of [1, 2, 3, 4]) expect(at(100, d), `direction ${d}`).toEqual([true, 525, 330]);
  });
  it('radius 50: the direction of the walk decides, and the fine pass searches a diagonal (Q2, Q3)', () => {
    expect([1, 2, 3, 4].map((d) => at(50, d))).toEqual([
      [true, 450, 344.4444274902344],
      [true, 479.4443664550781, 507.2221984863281],
      [true, 450, 344.4444274902344],
      [true, 479.4443664550781, 507.2221984863281],
    ]);
  });
  it('radius 250: ties in the fine pass are averaged (Q5)', () => {
    for (const d of [1, 2, 3, 4]) expect(at(250, d), `direction ${d}`).toEqual([true, 550, 333.3332824707031]);
  });
  it('a player with no structures has degenerate bounds and the whole map is scanned (Q4); units alone are valued and found', () => {
    const units: readonly Spec[] = [[300, 300, 400, ['vehicle']], [320, 310, 400, ['infantry']], [800, 600, 250, ['vehicle']]];
    expect(playerStructureBounds(fakeAi(units, 1), 2)).toEqual({ loX: 0, loY: 0, hiX: 0, hiY: 0 });
    expect(at(100, 1, units)).toEqual([true, 300, 300]);
    expect(at(100, 4, units)).toEqual([true, 300, 300]);
  });
});

describe('structure bounds and the value of a spot', () => {
  it('bounds are the box of the structures only (a vehicle outside it does not widen it)', () => {
    expect(playerStructureBounds(fakeAi(BASE, 1), 2)).toEqual({ loX: 400, loY: 300, hiX: 900, hiY: 700 });
  });
  it('a command center and a superweapon count a tenth against a military target; a sneak attack counts them five times and units negative five times', () => {
    const center = { x: 400, y: 300 };
    // the command center alone at its own position: factor 1; 1000 / 10; the Int is truncated
    expect(superweaponValue(fakeAi([BASE[0]!], 1), center, 2, 100, true)).toBe(100);
    expect(superweaponValue(fakeAi([BASE[0]!], 1), center, 2, 100, false)).toBe(5000);
    const unit: Spec = [400, 300, 100, ['vehicle']];
    expect(superweaponValue(fakeAi([unit], 1), center, 2, 100, true)).toBe(100);
    expect(superweaponValue(fakeAi([unit], 1), center, 2, 100, false)).toBe(-500);
  });
  it('the value falls to half at the edge and nothing counts outside the radius; a small radius is raised to 40', () => {
    const o: Spec = [450, 300, 1000, ['structure']];
    expect(superweaponValue(fakeAi([o], 1), { x: 400, y: 300 }, 2, 100, true)).toBe(750); // 50 of 100 away: 1 - 50/200
    expect(superweaponValue(fakeAi([o], 1), { x: 400, y: 300 }, 2, 40, true)).toBe(0); // 50 away from a radius-40 spot: outside
    expect(superweaponValue(fakeAi([o], 1), { x: 400, y: 300 }, 2, 10, true)).toBe(0); // raised to 40, still outside
    expect(superweaponValue(fakeAi([[420, 300, 1000, ['structure']]], 1), { x: 400, y: 300 }, 2, 10, true)).toBe(750); // inside the raised 40: 20 of 40 away, 1 - 20/80
  });
  it('an airborne aircraft is not a target, a landed one is', () => {
    const mk = (airborne: boolean): AiPlayer => {
      const ai = fakeAi([[400, 300, 500, ['aircraft']]], 1);
      (ai.w.objects()[0] as unknown as { slots: unknown }).slots = { physics: { isAirborne: () => airborne } };
      return ai;
    };
    expect(superweaponValue(mk(true), { x: 400, y: 300 }, 2, 100, true)).toBe(0);
    expect(superweaponValue(mk(false), { x: 400, y: 300 }, 2, 100, true)).toBe(500);
  });
});
