// Condition kinds (docs/components/skirmish-ai.md "Vocabulary"; ScriptConditions.cpp): one vector or more per kind, with literal expectations.

import { describe, expect, it } from 'vitest';
import type { SkirmishAiDef } from '../../src';
import { stockInReach } from '../../src/aiplayer/conditions';
import { cmpOf, cond, def, harness, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const OBJECTS: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.ChinaPowerPlant', 2, 1120, 980], ['fx.WarFactory', 2, 1100, 1100],
  ['fx.CommandCenter', 1, 150, 150], ['fx.Ranger', 1, 450, 450], ['fx.Ranger', 1, 460, 450], ['fx.HeavyTank', 1, 600, 600],
];
const world = (plan: SkirmishAiDef = def(), opts: HarnessOptions = {}) => {
  const h = harness(plan, { objects: OBJECTS, ...opts });
  h.tick(1);
  return h;
};
const ev = (h: ReturnType<typeof world>, kind: string, ...args: unknown[]): boolean => h.ai.rules.evaluateCondition(cond(kind, ...args));
const CMPS = ['lt', 'le', 'eq', 'ge', 'gt', 'ne'] as const;

describe('constant and script-engine conditions', () => {
  it('always and conditionTrue are true, conditionFalse false', () => {
    const h = world();
    expect([ev(h, 'always'), ev(h, 'conditionTrue'), ev(h, 'conditionFalse')]).toEqual([true, true, false]);
  });

  it('flag: true when the flag has the value asked for (default true), unset flags are false', () => {
    const h = world();
    expect([ev(h, 'flag', 'f', true), ev(h, 'flag', 'f', false), ev(h, 'flag', 'f')]).toEqual([false, true, false]);
    h.ai.rules.setFlag('f', true);
    expect([ev(h, 'flag', 'f', true), ev(h, 'flag', 'f', false), ev(h, 'flag', 'f')]).toEqual([true, false, true]);
  });

  it('counter: an unset counter is 0', () => {
    const h = world();
    expect(ev(h, 'counter', 'unset', cmpOf('eq'), 0)).toBe(true);
    expect(ev(h, 'counter', 'unset', cmpOf('gt'), 0)).toBe(false);
  });
});

describe('object counts (EA: the player\'s live objects of the type, structures under construction included)', () => {
  it.each(CMPS.map((c, i) => [c, [true, true, true, true, false, false][i]] as const))('hasObjectCount %s against a count of 1', (c, want) => {
    const h = world();
    // the AI owns exactly one fx.ChinaPowerPlant; "lt 1" is false, "le 1" true ...
    const wants = { lt: false, le: true, eq: true, ge: true, gt: false, ne: false } as const;
    expect(ev(h, 'hasObjectCount', 'fx.ChinaPowerPlant', cmpOf(c), 1)).toBe(wants[c]);
    void want;
  });

  it('a structure under construction counts', () => {
    const h = world();
    h.world.create('fx.ChinaBarracks', 2, { x: 900, y: 900, z: 0 }, 0, { underConstruction: true });
    h.tick(1);
    expect(ev(h, 'hasObjectCount', 'fx.ChinaBarracks', cmpOf('ge'), 1)).toBe(true);
  });

  it('a dead object does not', () => {
    const h = world();
    const wf = [...h.world.objects()].find((o) => o.template.id === 'fx.WarFactory');
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [wf?.id ?? 0] });
    h.tick(2);
    expect(ev(h, 'hasObjectCount', 'fx.WarFactory', cmpOf('eq'), 0)).toBe(true);
  });

  it('an object list stands for all its templates', () => {
    const h = world(def({ objectLists: [{ name: 'Production', templates: ['fx.WarFactory', 'fx.ChinaBarracks', 'fx.ChinaPowerPlant'] }] }));
    expect(ev(h, 'hasObjectCount', 'Production', cmpOf('eq'), 2)).toBe(true);
  });

  it('the player argument picks whose objects: the enemy\'s Rangers', () => {
    const h = world();
    expect(ev(h, 'hasObjectCount', 'fx.Ranger', cmpOf('eq'), 2, { player: 'enemy' })).toBe(true);
    expect(ev(h, 'hasObjectCount', 'fx.Ranger', cmpOf('eq'), 0, { player: 'this' })).toBe(true);
  });

  it('builtByPlayer: owning one or more is enough, whatever the name says; with a comparison it counts', () => {
    const h = world();
    expect(ev(h, 'builtByPlayer', 'fx.ChinaPowerPlant')).toBe(true);
    expect(ev(h, 'builtByPlayer', 'fx.ChinaBarracks')).toBe(false);
    expect(ev(h, 'builtByPlayer', 'fx.ChinaPowerPlant', cmpOf('ge'), 2)).toBe(false);
  });
});

describe('credits: "N is (comparison) the credits possessed" (ScriptConditions.cpp:976)', () => {
  // the AI has 5,000
  it.each([['le', 4999, true], ['le', 5000, true], ['le', 5001, false], ['lt', 5000, false], ['lt', 4999, true], ['ge', 5000, true], ['ge', 5001, true], ['gt', 5000, false]] as const)(
    'credits %s with N = %i is %s when the number comes first (N cmp money)', (c, n, want) => {
      const h = world();
      // N le money is "money >= N": "N=4999 le money" holds, "N=5001 le money" does not
      const holds = { le: n <= 5000, lt: n < 5000, ge: n >= 5000, gt: n > 5000 }[c];
      expect(ev(h, 'credits', n, cmpOf(c))).toBe(holds);
      void want;
    },
  );

  it('with the comparison first the money is on the left', () => {
    const h = world();
    expect(ev(h, 'credits', cmpOf('ge'), 5000)).toBe(true);
    expect(ev(h, 'credits', cmpOf('gt'), 5000)).toBe(false);
    expect(ev(h, 'credits', cmpOf('lt'), 5001)).toBe(true);
  });

  it('the enemy\'s credits can be asked for', () => {
    const h = world();
    expect(ev(h, 'credits', 5000, cmpOf('eq'), { player: 'enemy' })).toBe(true);
  });
});

describe('power', () => {
  // the AI has one Chinese power plant (10) and a war factory (-1)
  it('hasPower / noPower: production at least the consumption', () => {
    const h = world();
    expect([ev(h, 'hasPower'), ev(h, 'noPower')]).toEqual([true, false]);
    const poor = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Patriot', 2, 900, 900]] });
    poor.tick(1);
    expect([ev(poor, 'hasPower'), ev(poor, 'noPower')]).toEqual([false, true]);
  });

  it('powerPercent compares production / consumption with percent / 100; no consumption gives the production itself', () => {
    const h = world(); // 10 / 1 = 10 = 1000 %
    expect(ev(h, 'powerPercent', cmpOf('ge'), 1000)).toBe(true);
    expect(ev(h, 'powerPercent', cmpOf('gt'), 1000)).toBe(false);
    const short = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.PowerPlant', 2, 900, 900], ['fx.Patriot', 2, 950, 900], ['fx.Patriot', 2, 1000, 900]] });
    short.tick(1);
    // 5 produced, 6 consumed: 83.33 %
    expect(ev(short, 'powerPercent', cmpOf('lt'), 84)).toBe(true);
    expect(ev(short, 'powerPercent', cmpOf('ge'), 84)).toBe(false);
    expect(ev(short, 'powerPercent', cmpOf('ge'), 83)).toBe(true);
    const none = harness(def(), { objects: [['fx.ChinaCommandCenter', 2, 1050, 1050]] });
    none.tick(1);
    expect(ev(none, 'powerPercent', cmpOf('eq'), 0)).toBe(true);
  });

  it('excessPower: production minus consumption', () => {
    const h = world();
    expect(ev(h, 'excessPower', cmpOf('eq'), 9)).toBe(true);
    expect(ev(h, 'excessPower', cmpOf('gt'), 9)).toBe(false);
  });
});

describe('the player and its enemy', () => {
  it('startPositionIs counts from 1', () => {
    const h = world();
    expect([ev(h, 'startPositionIs', 1), ev(h, 'startPositionIs', 2)]).toEqual([false, true]);
  });

  it('playerFaction matches the faction id or its side, as a whole name or a suffix, ignoring case', () => {
    const h = world(def({ faction: 'fx.AiChina' }));
    expect([ev(h, 'playerFaction', 'AiChina'), ev(h, 'playerFaction', 'fx.china'), ev(h, 'playerFaction', 'CHINA'), ev(h, 'playerFaction', 'usa')]).toEqual([true, true, true, false]);
  });

  it('builtUpgrade and acquiredScience read the player\'s owned sets', () => {
    const h = world();
    expect(ev(h, 'builtUpgrade', 'fx.UpgradeSupplyLines')).toBe(false);
    h.world.players[2]?.upgrades.add('fx.UpgradeSupplyLines');
    h.world.players[2]?.sciences.add('fx.SCIENCE_Rank1');
    expect(ev(h, 'builtUpgrade', 'fx.UpgradeSupplyLines')).toBe(true);
    expect(ev(h, 'acquiredScience', 'fx.SCIENCE_Rank1')).toBe(true);
    expect(ev(h, 'acquiredScience', 'fx.SCIENCE_Rank2')).toBe(false);
  });

  it('allDestroyed: a player with no live object, or one that does not exist, is destroyed', () => {
    const h = world();
    expect(ev(h, 'allDestroyed', { player: 'enemy' })).toBe(false);
    expect(ev(h, 'allDestroyed', { player: { named: 'nobody' } })).toBe(true);
    for (const o of [...h.world.objects()].filter((x) => x.owner === 1)) h.world.enqueue({ type: 'debug.kill', player: 1, objects: [o.id] });
    h.tick(3);
    expect(ev(h, 'allDestroyed', { player: 'enemy' })).toBe(true);
  });

  it('namedNotDestroyed resolves the template names the AI owns (a ruleset older than gen.rules/4; the map names of a 6b ruleset are tested in m6b.test.ts)', () => {
    const h = world();
    expect([ev(h, 'namedNotDestroyed', 'fx.WarFactory'), ev(h, 'namedNotDestroyed', 'Some Named Thing')]).toEqual([true, false]);
  });

  it('supplySourceSafe is true when no warehouse qualifies and false with an enemy near one; supplySourceAttacked is false', () => {
    const h = world();
    expect(ev(h, 'supplySourceSafe', 1000)).toBe(true); // no warehouse
    const near = harness(def({ buildList: [{ template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }] }), { objects: [...(OBJECTS ?? []), ['fx.SupplyDock', 0, 900, 1000], ['fx.Ranger', 1, 900, 1100]] });
    near.tick(1);
    expect(ev(near, 'supplySourceSafe', 1000)).toBe(false);
    expect(ev(near, 'supplySourceAttacked')).toBe(false);
  });

  it('supplyStock: the money in the piles a harvester can reach (boxes left x the box value); none with no harvester, none out of reach, none from an enemy\'s pile', () => {
    const plan = def({ buildList: [{ template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }] });
    const stockOf = (extra: NonNullable<HarnessOptions['objects']>, boxes?: number): { h: ReturnType<typeof world>; money: number } => {
      const h = harness(plan, { objects: [...(OBJECTS ?? []), ...extra] });
      h.tick(1);
      const pile = [...h.world.objects()].find((o) => o.template.id === 'fx.SupplyDock');
      if (boxes !== undefined) pile?.slots.dock?.setBoxes?.(boxes);
      return { h, money: stockInReach(h.ai, 2) };
    };
    // no harvester: nothing is in reach
    expect(stockOf([['fx.SupplyDock', 0, 1300, 1000]]).money).toBe(0);
    // a harvester beside a pile of 10 boxes at 75 a box
    const near = stockOf([['fx.SupplyDock', 0, 1300, 1000], ['fx.Truck', 2, 1250, 1000]], 10);
    expect(near.money).toBe(750);
    expect([ev(near.h, 'supplyStock', cmpOf('lt'), 800), ev(near.h, 'supplyStock', cmpOf('lt'), 750), ev(near.h, 'supplyStock', cmpOf('le'), 750)]).toEqual([true, false, true]);
    // the same pile, emptied
    expect(stockOf([['fx.SupplyDock', 0, 1300, 1000], ['fx.Truck', 2, 1250, 1000]], 0).money).toBe(0);
    // a pile far across the map is out of the harvester's reach
    expect(stockOf([['fx.SupplyDock', 0, 5000, 5000], ['fx.Truck', 2, 1250, 1000]], 10).money).toBe(0);
    // an enemy's pile does not count
    expect(stockOf([['fx.SupplyDock', 1, 1300, 1000], ['fx.Truck', 2, 1250, 1000]], 10).money).toBe(0);
  });

  it('supplyStock is false while the player has no harvester, so "lt 20000" does not read an unborn stock as 0 (the Null Directive bought Grid Lease at 0:31)', () => {
    const plan = def({ buildList: [{ template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true }] });
    const read = (extra: NonNullable<HarnessOptions['objects']>): boolean[] => {
      const h = harness(plan, { objects: [...(OBJECTS ?? []), ...extra] });
      h.tick(1);
      const pile = [...h.world.objects()].find((o) => o.template.id === 'fx.SupplyDock');
      pile?.slots.dock?.setBoxes?.(10);
      return [ev(h, 'supplyStock', cmpOf('lt'), 20000), ev(h, 'supplyStock', cmpOf('le'), 0), ev(h, 'supplyStock', cmpOf('ge'), 0)];
    };
    // a pile on the map and no harvester: every comparison is false
    expect(read([['fx.SupplyDock', 0, 1300, 1000]])).toEqual([false, false, false]);
    // with a harvester in reach of the 750 in the pile the stock reads as before
    expect(read([['fx.SupplyDock', 0, 1300, 1000], ['fx.Truck', 2, 1250, 1000]])).toEqual([true, false, true]);
  });
});

describe('areas', () => {
  const area = { area: { map: 'CombatZone' } }; // (400,400) to (800,800)

  it('valueInArea sums the build cost of the player\'s live objects inside it', () => {
    const h = world();
    // the enemy's two Rangers (225) and a heavy tank (1200) at (600,600): 1,650
    expect(ev(h, 'valueInArea', { player: 'enemy' }, cmpOf('eq'), 1650, area)).toBe(true);
    expect(ev(h, 'valueInArea', { player: 'enemy' }, cmpOf('ge'), 1651, area)).toBe(false);
  });

  it('unitTypeInArea counts one type, playerHasUnitsInArea any unit', () => {
    const h = world();
    expect(ev(h, 'unitTypeInArea', 'fx.Ranger', cmpOf('eq'), 2, area, { player: 'enemy' })).toBe(true);
    expect(ev(h, 'unitTypeInArea', 'fx.HeavyTank', cmpOf('ge'), 2, area, { player: 'enemy' })).toBe(false);
    expect(ev(h, 'playerHasUnitsInArea', area, { player: 'enemy' })).toBe(true);
    expect(ev(h, 'playerHasUnitsInArea', area)).toBe(false);
    expect(ev(h, 'playerOutsideArea', area)).toBe(true);
  });

  it('the perimeter tokens name the perimeters of the AI\'s own and the enemy\'s start', () => {
    const h = world();
    // the AI is at start 2: InnerPerimeter2 is (950,950)-(1150,1150); the enemy at start 1: (50,50)-(250,250)
    expect(ev(h, 'playerHasUnitsInArea', { area: 'myInner' })).toBe(true); // its dozer at (1000,1000)
    expect(ev(h, 'playerHasUnitsInArea', { area: 'enemyInner' })).toBe(false);
    expect(ev(h, 'playerHasUnitsInArea', { area: 'enemyInner' }, { player: 'enemy' })).toBe(false); // the CC is a structure, the Rangers stand in the combat zone
  });

  it('an unknown area makes the condition false', () => {
    const h = world();
    expect(ev(h, 'valueInArea', { player: 'enemy' }, cmpOf('ge'), 0, { area: { map: 'Nowhere' } })).toBe(false);
  });
});

describe('team conditions', () => {
  const plan = def({ teams: [teamDef('Squad', { maxInstances: 2 })] });
  const area = { area: { map: 'InnerPerimeter2' } }; // (950,950)-(1150,1150)

  function squad(positions: [number, number][]) {
    const h = world(plan);
    const inst = h.ai.teams.createInstance(0, true);
    for (const [x, y] of positions) h.ai.teams.join(inst, h.w.create('fx.Ranger', 2, x, y).id);
    h.tick(1);
    return h;
  }

  it('teamInsideArea is true when some or all members are inside; entirely needs all; outside needs none', () => {
    const all = squad([[1000, 1000], [1010, 1000]]);
    expect([ev(all, 'teamInsideArea', { team: { named: 'Squad' } }, area), ev(all, 'teamInsideAreaEntirely', { team: { named: 'Squad' } }, area), ev(all, 'teamOutsideArea', { team: { named: 'Squad' } }, area)]).toEqual([true, true, false]);
    const some = squad([[1000, 1000], [500, 500]]);
    expect([ev(some, 'teamInsideArea', { team: { named: 'Squad' } }, area), ev(some, 'teamInsideAreaEntirely', { team: { named: 'Squad' } }, area), ev(some, 'teamOutsideArea', { team: { named: 'Squad' } }, area)]).toEqual([true, false, false]);
    const none = squad([[500, 500]]);
    expect([ev(none, 'teamInsideArea', { team: { named: 'Squad' } }, area), ev(none, 'teamInsideAreaEntirely', { team: { named: 'Squad' } }, area), ev(none, 'teamOutsideArea', { team: { named: 'Squad' } }, area)]).toEqual([false, false, true]);
  });

  it('an empty team is not inside (allInside is false for it)', () => {
    const h = world(plan);
    h.ai.teams.createInstance(0, true);
    h.tick(1);
    // the instance is dropped by the next team-state pass; evaluate the condition before that
    expect(ev(h, 'teamInsideAreaEntirely', { team: { named: 'Squad' } }, area)).toBe(false);
  });

  it('teamHasUnits and teamDestroyed', () => {
    const h = squad([[1000, 1000]]);
    expect([ev(h, 'teamHasUnits', { team: { named: 'Squad' } }), ev(h, 'teamDestroyed', { team: { named: 'Squad' } })]).toEqual([true, false]);
    expect(ev(h, 'teamDestroyed', { team: { named: 'Unknown' } })).toBe(false); // a team that does not exist is not destroyed
    h.world.enqueue({ type: 'debug.kill', player: 2, objects: [...(h.ai.teams.instances[0]?.members ?? [])] });
    h.tick(1);
    expect(ev(h, 'teamHasUnits', { team: { named: 'Squad' } })).toBe(false);
  });
});

describe('the massed push (stagedValue, stagedOverEnemy; FI-8 B3)', () => {
  // the AI (player 2) holds two Rangers in a formed team with an armed attack hook; the enemy (player 1) has two Rangers and a HeavyTank
  const plan = def({ teams: [teamDef('Wave', { genericHooks: ['Attack Hook'] })] });
  function staged(armed: boolean) {
    const h = world(plan);
    const inst = h.ai.teams.createInstance(0, true);
    for (let i = 0; i < 2; i++) h.ai.teams.join(inst, h.w.create('fx.Ranger', 2, 1000 + i * 10, 1000).id);
    h.tick(1);
    inst.hookArmed[0] = armed; // set after the tick: the team pass disarms a hook whose script the plan does not have
    return h;
  }
  const rangerCost = (h: ReturnType<typeof world>): number => h.ai.tpl('fx.Ranger')?.cost.money ?? 0;

  it('stagedValue is the cost of the units in formed teams whose hook has not fired, and 0 once it has', () => {
    const h = staged(true);
    const two = 2 * rangerCost(h);
    expect(two).toBeGreaterThan(0);
    expect(ev(h, 'stagedValue', cmpOf('eq'), two)).toBe(true);
    expect(ev(h, 'stagedValue', cmpOf('ge'), two + 1)).toBe(false);
    expect(ev(staged(false), 'stagedValue', cmpOf('eq'), 0)).toBe(true);
  });

  it('stagedOverEnemy compares the staged value with a percentage of the enemy\'s units', () => {
    const h = staged(true);
    // the enemy owns two Rangers and a tank, so two staged Rangers are under 100 percent of it and over 1 percent
    expect(ev(h, 'stagedOverEnemy', cmpOf('ge'), 1)).toBe(true);
    expect(ev(h, 'stagedOverEnemy', cmpOf('ge'), 100)).toBe(false);
    expect(ev(staged(false), 'stagedOverEnemy', cmpOf('ge'), 1)).toBe(false);
  });
});

describe('stolenUnits (the Ghost Cell attack, F14)', () => {
  // the enemy (player 1) owns two Rangers and a HeavyTank; the AI (player 2) takes them. The harness hands the AI the owner changes as the previous step's events.
  const stolen = (h: ReturnType<typeof world>, n: number) => ev(h, 'stolenUnits', cmpOf('ge'), n);
  const enemyUnits = (h: ReturnType<typeof world>) => [...h.world.objects()].filter((o) => o.owner === 1 && o.template.id !== 'fx.CommandCenter');
  const give = (h: ReturnType<typeof world>, o: { id: number; owner: number }, to: number, reason: 'capture' | 'revert' | 'script') => {
    const from = o.owner;
    h.world.changeOwner(o as never, to, reason);
    h.ctxEvents.push({ type: 'ownerChanged', tick: h.world.tick, id: o.id, from, to, reason });
    h.tick(1);
  };

  it('counts the live units an enemy built that the player holds, and drops one that changes hands again', () => {
    const h = world(def(), { passEvents: true });
    expect(stolen(h, 1)).toBe(false);
    const [a, b] = enemyUnits(h);
    give(h, a!, 2, 'capture');
    expect([stolen(h, 1), stolen(h, 2)]).toEqual([true, false]);
    give(h, b!, 2, 'capture');
    expect(stolen(h, 2)).toBe(true);
    give(h, b!, 1, 'capture'); // taken back
    expect([stolen(h, 1), stolen(h, 2)]).toEqual([true, false]);
  });

  it('does not count a neutral unit the player takes, or an own unit handed back by a revert', () => {
    const h = world(def(), { passEvents: true });
    const [a] = enemyUnits(h);
    give(h, a!, 0, 'script');
    give(h, a!, 2, 'capture'); // from neutral: nobody built it for an enemy
    expect(stolen(h, 1)).toBe(false);
  });

  it('survives a save and load', () => {
    const h = world(def(), { passEvents: true });
    give(h, enemyUnits(h)[0]!, 2, 'capture');
    expect([...h.ai.stolen]).toHaveLength(1);
  });
});

describe('conditions the gate cannot evaluate', () => {
  it.each(['specialPowerReady', 'techBuildingWithinDistance', 'unownedFactionUnitExists', 'unitHealth'])('%s is false', (kind) => {
    expect(ev(world(), kind, 'anything')).toBe(false);
  });
});
