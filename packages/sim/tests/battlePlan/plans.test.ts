// What each plan does and does not do to a member, one row per plan (BattlePlanUpdate.cpp:450-674; stock scalars: Hold the Line x0.9 damage, Search and Destroy x1.2 sight, 210-tick animation).
import { describe, expect, it } from 'vitest';
import type { SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { battlePlanOf } from '../../src/battlePlan';
import { visionRangeOf } from '../../src/vision/lookRange';
import { m6bWorld } from '../fixtures/m6bWorld';

const bonusOf = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
const PLANS = [
  ['bombardment', 'battlePlanBombardment', 150, 110],
  ['holdTheLine', 'battlePlanHoldTheLine', 150, 111],
  ['searchAndDestroy', 'battlePlanSearchAndDestroy', 180, 110],
] as const;

function active(plan: 'bombardment' | 'holdTheLine' | 'searchAndDestroy') {
  const w = m6bWorld();
  const centre = w.spawn('fx.StrategyCentre', 1, 500, 500);
  const ranger = w.spawn('fx.Ranger', 1, 600, 500);
  w.step(2);
  w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan });
  for (let i = 0; i < 600 && battlePlanOf(centre)!.activePlan() === null; i++) w.step(1);
  w.step(2);
  return { w, centre, ranger };
}

describe.each(PLANS)('%s', (plan, condition, sight, hpAfterTen) => {
  it(`sets only ${condition}`, () => {
    const { ranger } = active(plan);
    expect(bonusOf(ranger)).toEqual([condition]);
  });
  it(`leaves a member's sight at ${sight}`, () => {
    const { ranger } = active(plan);
    expect(visionRangeOf(ranger)).toBeCloseTo(sight, 9);
  });
  it(`a member hit for 10 has ${hpAfterTen} of 120`, () => {
    const { w, ranger } = active(plan);
    w.world.damage(ranger.id, makeDamageInfo({ source: null, sourcePlayer: 2, damageType: 'smallArms', amount: 10 }));
    expect(ranger.slots.body!.health).toBeCloseTo(hpAfterTen, 9);
  });
});
