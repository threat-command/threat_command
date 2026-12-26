// Strategy Center battle plans (docs/components/battle-plans.md; vectors tests/vectors/battle-plans.json), with the stock block of the Strategy Center (animation 7,000 ms = 210 ticks, paralyse
// 5,000 ms = 150, Hold the Line damage x0.9, Search and Destroy sight x1.2, the center's own x2.0). Mutation 15 (a new object does not get the active bonus) is BP2.
import { describe, expect, it } from 'vitest';
import type { SimEvent, SimObject } from '../../src';
import { makeDamageInfo } from '../../src/combat/damage';
import { battlePlanOf, paralysedUntil, playerBattlePlans, spyVisionOf } from '../../src/battlePlan';
import { hasStatus } from '../../src/core/status';
import { visionRangeOf } from '../../src/vision/lookRange';
import vectors from '../vectors/battle-plans.json';
import { m6bWorld } from '../fixtures/m6bWorld';
import type { M6bWorld } from '../fixtures/m6bWorld';

const health = (o: SimObject): number => o.slots.body?.health ?? 0;
const bonusOf = (o: SimObject): readonly string[] => (o.slots.weapons as unknown as { bonusConditions(): readonly string[] }).bonusConditions();
const hit = (w: M6bWorld, o: SimObject, amount: number): void => w.world.damage(o.id, makeDamageInfo({ source: null, sourcePlayer: 2, damageType: 'smallArms', amount }));
const disabled = (o: SimObject): boolean => (o.disabled[0] ?? 0) !== 0;

function setup(): { w: M6bWorld; centre: SimObject; ranger: SimObject } {
  const w = m6bWorld();
  const centre = w.spawn('fx.StrategyCentre', 1, 500, 500);
  const ranger = w.spawn('fx.Ranger', 1, 600, 500);
  w.step(2);
  return { w, centre, ranger };
}

function choose(w: M6bWorld, centre: SimObject, plan: 'bombardment' | 'holdTheLine' | 'searchAndDestroy'): number {
  w.world.enqueue({ type: 'battlePlan', player: 1, objects: [centre.id], plan });
  w.step(1);
  return w.world.tick; // the tick the command ran
}

function untilActive(w: M6bWorld, centre: SimObject): number {
  for (let i = 0; i < 600 && battlePlanOf(centre)!.activePlan() === null; i++) w.step(1);
  return w.world.tick;
}

describe('the state machine', () => {
  it('BP1 idle -> unpacking on the command tick -> active 210 ticks later (the animation time); nothing counts before that', () => {
    const { w, centre, ranger } = setup();
    const cmd = choose(w, centre, 'holdTheLine');
    expect(battlePlanOf(centre)!.state().status).toBe('unpacking');
    hit(w, ranger, 10);
    expect(health(ranger)).toBe(110); // 10 of 120: no scalar yet
    const active = untilActive(w, centre);
    expect(active - cmd).toBe(vectors.animationTicks);
    expect(playerBattlePlans(w.world, 1).counts.holdTheLine).toBe(1);
    hit(w, ranger, 10);
    expect(health(ranger)).toBeCloseTo(110 - 10 * vectors.holdTheLine.damageScalar, 9);
  });

  it('BP2 (mutation 15) an object made while a plan is active has the bonus too, within a tick', () => {
    const { w, centre } = setup();
    choose(w, centre, 'holdTheLine');
    untilActive(w, centre);
    const fresh = w.spawn('fx.Ranger', 1, 650, 500);
    w.step(2);
    hit(w, fresh, 10);
    expect(health(fresh)).toBeCloseTo(120 - 10 * vectors.holdTheLine.damageScalar, 9);
    const enemyRanger = w.spawn('fx.Ranger', 2, 700, 500);
    w.step(2);
    hit(w, enemyRanger, 10);
    expect(health(enemyRanger)).toBe(110); // other players' objects are not members
  });

  it('BP3 an aircraft and a structure are not members; a ranger is', () => {
    const { w, centre, ranger } = setup();
    const chinook = w.spawn('fx.Chinook', 1, 650, 560);
    const bunker = w.spawn('fx.Bunker', 1, 700, 560);
    choose(w, centre, 'holdTheLine');
    untilActive(w, centre);
    w.step(2);
    hit(w, chinook, 10);
    expect(health(chinook)).toBe(290); // 300 hp
    hit(w, bunker, 10);
    expect(health(bunker)).toBe(390); // 400 hp
    hit(w, ranger, 10);
    expect(health(ranger)).toBeCloseTo(111, 9);
  });
});

describe('the three plans', () => {
  it('BP4 Hold the Line: the center\'s maximum health doubles with its ratio (800 -> 1,600); the plan ends: back to 800 and the ratio is kept', () => {
    const { w, centre, ranger } = setup();
    centre.slots.body!.changeHealth(-400); // 400 of 800
    choose(w, centre, 'holdTheLine');
    let before = health(centre);
    while (battlePlanOf(centre)!.activePlan() === null) {
      before = health(centre);
      w.step(1);
    }
    expect(centre.slots.body!.maxHealth).toBe(vectors.holdTheLine.centerMaxHealth);
    expect(health(centre) / centre.slots.body!.maxHealth).toBeCloseTo(before / 800, 2); // the ratio is kept (a structure regenerates a little, hence the tolerance)
    expect(health(centre)).toBeGreaterThan(2 * before - 1);
    const doubled = health(centre);
    choose(w, centre, 'bombardment'); // packs the old plan up
    expect(centre.slots.body!.maxHealth).toBe(800);
    expect(health(centre) / 800).toBeCloseTo(doubled / 1600, 2);
    expect(playerBattlePlans(w.world, 1).counts.holdTheLine).toBe(0);
    hit(w, ranger, 10);
    expect(health(ranger)).toBe(110);
  });

  it('BP5 Search and Destroy: members see 1.2 times as far, the center 2.0 times; both revert', () => {
    const { w, centre, ranger } = setup();
    expect(visionRangeOf(ranger)).toBe(150);
    expect(visionRangeOf(centre)).toBe(200);
    choose(w, centre, 'searchAndDestroy');
    untilActive(w, centre);
    w.step(2);
    expect(visionRangeOf(ranger)).toBeCloseTo(150 * vectors.searchAndDestroy.memberSight, 9);
    expect(visionRangeOf(centre)).toBeCloseTo(200 * vectors.searchAndDestroy.centerSight, 9);
    expect(bonusOf(ranger)).toContain('battlePlanSearchAndDestroy');
    choose(w, centre, 'holdTheLine');
    w.step(2);
    expect(visionRangeOf(ranger)).toBeCloseTo(150, 9);
    expect(visionRangeOf(centre)).toBeCloseTo(200, 9);
    expect(bonusOf(ranger)).not.toContain('battlePlanSearchAndDestroy');
  });

  it('BP6 Bombardment sets the weapon-bonus condition on the members and nothing else', () => {
    const { w, centre, ranger } = setup();
    choose(w, centre, 'bombardment');
    untilActive(w, centre);
    expect(bonusOf(ranger)).toEqual(['battlePlanBombardment']);
    hit(w, ranger, 10);
    expect(health(ranger)).toBe(110);
  });
});

describe('changing plan', () => {
  it('BP7 packing paralyses the members for 150 ticks from the start of the pack; the new plan unpacks after the 210-tick pack, then 210 more', () => {
    const { w, centre, ranger } = setup();
    const dozer = w.spawn('fx.Chinook', 1, 650, 560); // an aircraft: not a member
    choose(w, centre, 'holdTheLine');
    untilActive(w, centre);
    expect(disabled(ranger)).toBe(false);
    const cmd = choose(w, centre, 'bombardment'); // the command tick: the center's update of that tick starts the pack
    const packStart = w.world.tick;
    expect(battlePlanOf(centre)!.state().status).toBe('packing');
    expect(disabled(ranger)).toBe(true);
    expect(disabled(dozer)).toBe(false);
    expect(paralysedUntil(w.world, ranger.id)).toBe(packStart + vectors.paralyzeTicks);
    w.step(vectors.paralyzeTicks - 1);
    expect(disabled(ranger)).toBe(true);
    w.step(1);
    expect(disabled(ranger)).toBe(false);
    expect(hasStatus(ranger.status, 'destroyed')).toBe(false);
    const done = untilActive(w, centre);
    expect(battlePlanOf(centre)!.activePlan()).toBe('bombardment');
    expect(done - packStart).toBe(2 * vectors.animationTicks + 1); // 210 packing, one idle tick, 210 unpacking
    expect(cmd).toBe(packStart);
  });

  it('BP8 the same plan chosen again changes nothing; a command to something without a center is refused', () => {
    const { w, centre } = setup();
    choose(w, centre, 'holdTheLine');
    untilActive(w, centre);
    const cmd = choose(w, centre, 'holdTheLine');
    w.step(5);
    expect(battlePlanOf(centre)!.state().status).toBe('active');
    expect(playerBattlePlans(w.world, 1).counts.holdTheLine).toBe(1);
    const bunker = w.spawn('fx.Bunker', 1, 800, 800);
    w.world.enqueue({ type: 'battlePlan', player: 1, objects: [bunker.id], plan: 'holdTheLine' });
    const events: SimEvent[] = w.step(1);
    expect(events.some((e) => e.type === 'commandRejected' && e.reason === 'invalidTarget')).toBe(true);
    expect(cmd).toBeGreaterThan(0);
  });

  it('BP9 a center that dies with a plan active takes it off the army; an object that changes owner loses its owner\'s bonus', () => {
    const { w, centre, ranger } = setup();
    choose(w, centre, 'holdTheLine');
    untilActive(w, centre);
    w.world.changeOwner(ranger, 2, 'capture');
    w.step(2);
    hit(w, ranger, 10);
    expect(health(ranger)).toBe(110); // player 2 has no plan: the scalar came off
    w.world.kill(centre.id, { damage: { source: null, sourcePlayer: null, damageType: 'unresistable', deathType: 'normal', amount: 0, weapon: null }, killer: null });
    const other = w.spawn('fx.Ranger', 1, 650, 500);
    expect(playerBattlePlans(w.world, 1).counts.holdTheLine).toBe(0);
    w.step(3);
    hit(w, other, 10);
    expect(health(other)).toBe(110);
  });
});

describe('spy vision', () => {
  it('BP10 an active spy vision shows the enemy\'s objects through their own eyes: the cell around an enemy ranger far from any of ours is clear for 60 ticks and fogged after the look runs out', () => {
    const w = m6bWorld();
    const centre = w.spawn('fx.B.SpyCentre', 1, 100, 100);
    w.spawn('fx.B.Enemy', 2, 900, 900); // cell (22, 22) of 40, far from anything player 1 owns
    w.step(3);
    expect(w.world.vision.cell(1, 22, 22)).not.toBe('clear');
    spyVisionOf(centre)!.activate(60);
    w.step(3);
    expect(spyVisionOf(centre)!.isActive()).toBe(true);
    expect(w.world.vision.cell(1, 22, 22)).toBe('clear');
    w.step(62);
    expect(spyVisionOf(centre)!.isActive()).toBe(false);
    w.step(w.world.gameData.vision.unlookPersistTicks + 2);
    expect(w.world.vision.cell(1, 22, 22)).not.toBe('clear');
  });
});
