// `objectiveThreat` (objectives/hostility.ts, docs/components/objective.md): whether a capturable structure will fire on a player, and how far it reaches, on the real 2050 rules (the four
// `u2050.obj.*` structures). Players: 1 and 2 are enemies, 2 and 3 are enemies, 3 is neutral to 1, 4 is an ally of 1 and neutral to 2.
import { describe, expect, it } from 'vitest';
import type { PlayerSetup, SimObject } from '../../src';
import { objectiveThreat } from '../../src';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const CANNON = 'u2050.obj.MisfireCannon';
const TOWER = 'u2050.obj.DroneTower';
const FACTORY = 'u2050.obj.WarFactory';
const SOLAR = 'u2050.obj.SolarTower';

const PLAYERS: PlayerSetup[] = [
  { index: 1, faction: 'u2050.FactionArgent', color: 1, money: 100000, relations: [{ with: 2, relation: 'enemies' }, { with: 4, relation: 'allies' }] },
  { index: 2, faction: 'u2050.FactionKiln', color: 2, money: 100000, relations: [{ with: 3, relation: 'enemies' }] },
  { index: 3, faction: 'u2050.FactionFray', color: 3, money: 100000 },
  { index: 4, faction: 'u2050.FactionArgent', color: 4, money: 100000 },
];

const AT = { x: 1500, y: 1500 };
const world = (edit?: (files: RulesFiles) => void): U2050World => u2050World(3, edit, 300, undefined, PLAYERS);

/** The structure owned by nobody, after a couple of ticks so its weapon-set flag has settled. */
function neutral(g: U2050World, template: string): SimObject {
  const o = g.make(template, 0, AT.x, AT.y);
  g.run(2);
  return o;
}

/** The answer for players 1 to 4: 0 for null, else "range/minRange". */
const threatened = (g: U2050World, o: SimObject): (number | string)[] => [1, 2, 3, 4].map((p) => {
  const t = objectiveThreat(g.world, o, p);
  return t === null ? 0 : `${t.range}/${t.minRange}`;
});

describe('objectiveThreat on the 2050 rules', () => {
  it('an unheld cannon and an unheld drone tower threaten every player, with the reach in the rules data', () => {
    const g = world();
    expect(threatened(g, neutral(g, CANNON))).toEqual(['480/120', '480/120', '480/120', '480/120']);
    const g2 = world();
    expect(threatened(g2, neutral(g2, TOWER))).toEqual(['180/0', '180/0', '180/0', '180/0']);
  });

  it('a cannon held by player 1 threatens its enemy 2 only: not player 1, its ally 4, or player 3, neutral to it', () => {
    const g = world();
    const cannon = neutral(g, CANNON);
    g.world.changeOwner(cannon, 1, 'capture');
    expect(threatened(g, cannon)).toEqual([0, '480/120', 0, 0]);
  });

  it('a drone tower held by player 1 threatens player 2 and player 3, not player 1 or its ally 4; a recapture moves the safe side', () => {
    const g = world();
    const tower = neutral(g, TOWER);
    g.world.changeOwner(tower, 1, 'capture');
    expect(threatened(g, tower)).toEqual([0, '180/0', '180/0', 0]);
    g.world.changeOwner(tower, 2, 'capture');
    expect(threatened(g, tower)).toEqual(['180/0', 0, '180/0', '180/0']);
    g.world.changeOwner(tower, 0, 'revert');
    expect(threatened(g, tower)).toEqual(['180/0', '180/0', '180/0', '180/0']);
  });

  it('the factory and the solar tower never threaten, held or not', () => {
    for (const template of [FACTORY, SOLAR]) {
      const g = world();
      const o = neutral(g, template);
      expect(threatened(g, o)).toEqual([0, 0, 0, 0]);
      g.world.changeOwner(o, 1, 'capture');
      expect(threatened(g, o)).toEqual([0, 0, 0, 0]);
    }
  });

  it('an object without the component, and player 0, are never threatened', () => {
    const g = world();
    const cannon = neutral(g, CANNON);
    const depot = g.make('u2050.Depot', 1, AT.x + 900, AT.y);
    expect(objectiveThreat(g.world, depot, 2)).toBeNull();
    expect(objectiveThreat(g.world, cannon, 0)).toBeNull();
  });

  it('the reach is read from the weapon set in use: editing the rules changes the answer, and the swap on capture picks the other weapon', () => {
    const edit = (files: RulesFiles): void => {
      const weapons = files['weapons']!.entries as { id: string; range: number; minRange: number }[];
      const set = (id: string, range: number, minRange: number): void => {
        const w = weapons.find((e) => e.id === id)!;
        w.range = range;
        w.minRange = minRange;
      };
      set('u2050.Weapon_ObjMisfireShell', 555, 77);
      set('u2050.Weapon_ObjAccurateShell', 400, 90);
      set('u2050.Weapon_ObjDroneSwarm', 222, 0);
    };
    const g = world(edit);
    const cannon = neutral(g, CANNON);
    expect(objectiveThreat(g.world, cannon, 2)).toEqual({ range: 555, minRange: 77 });
    g.world.changeOwner(cannon, 1, 'capture');
    expect(objectiveThreat(g.world, cannon, 2)).toEqual({ range: 400, minRange: 90 });
    const tower = neutral(g, TOWER);
    expect(objectiveThreat(g.world, tower, 1)).toEqual({ range: 222, minRange: 0 });
  });
});

describe('objectiveThreat agrees with the targeting', () => {
  /** A Tinker of each player `d` from the structure, each on its own side. */
  function tinkers(g: U2050World, d: number): void {
    const at = (owner: number, dx: number, dy: number): SimObject => g.world.create('u2050.Tinker', owner, { x: AT.x + dx, y: AT.y + dy, z: 0 }, 0);
    at(1, d, 0);
    at(2, -d, 0);
    at(3, 0, d);
    at(4, 0, -d);
  }
  /** The players the structure picks for itself within `range`, each asked alone so the nearest does not hide the rest. */
  const picks = (g: U2050World, o: SimObject, range: number): number[] => [1, 2, 3, 4].filter((p) => g.world.services.combat.targeting.find(o, range, { filter: (c) => c.owner === p }) !== null);
  const named = (g: U2050World, o: SimObject): number[] => [1, 2, 3, 4].filter((p) => objectiveThreat(g.world, o, p) !== null);

  // `d` is inside the weapon's reach and outside its minimum range; the expected lists are written out by hand
  const cases: { template: string; holder: number; d: number; range: number; expected: number[] }[] = [
    { template: CANNON, holder: 0, d: 300, range: 480, expected: [1, 2, 3, 4] },
    { template: CANNON, holder: 1, d: 300, range: 480, expected: [2] },
    { template: CANNON, holder: 2, d: 300, range: 480, expected: [1, 3] }, // 4 is neutral to 2
    { template: TOWER, holder: 0, d: 100, range: 180, expected: [1, 2, 3, 4] },
    { template: TOWER, holder: 1, d: 100, range: 180, expected: [2, 3] },
    { template: TOWER, holder: 2, d: 100, range: 180, expected: [1, 3, 4] },
    { template: FACTORY, holder: 1, d: 100, range: 180, expected: [] },
    { template: SOLAR, holder: 0, d: 100, range: 180, expected: [] },
  ];

  for (const c of cases) {
    it(`${c.template.slice(10)} held by ${c.holder}: the helper names ${JSON.stringify(c.expected)} and the targeting acquires exactly those from ${c.d} away`, () => {
      const g = world();
      const o = neutral(g, c.template);
      if (c.holder !== 0) g.world.changeOwner(o, c.holder, 'capture');
      tinkers(g, c.d);
      expect(named(g, o)).toEqual(c.expected);
      expect(picks(g, o, c.range)).toEqual(c.expected);
    });
  }
});
