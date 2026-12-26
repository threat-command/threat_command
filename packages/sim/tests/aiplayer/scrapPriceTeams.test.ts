// 2050 Fray, slice F13 (docs/plans/2050-generals-fray-build.md 1.6, "Heap scrap price"): the AI's production asks the scrap bank, not only money, before it picks a team with a scrap-priced
// unit (the Heap), or the refused order is queued and waits again and again. The scrap-priced unit here is the fixture's Heavy Tank (1200 money) with `scrapPrice: 500` added by the patch.
// Money is rich throughout, so the money threshold alone would pick the team.
import { describe, expect, it } from 'vitest';
import type { AiTeamDef, RulesetInput } from '../../src';
import { cond, def, harness, script, teamDef } from './harness';
import type { HarnessOptions } from './harness';

const TANK = 'fx.HeavyTank';
const RANGER = 'fx.Ranger';
const LIST = [
  { template: 'fx.ChinaCommandCenter', pos: { x: 0, y: 0 }, angleDeg: 0, rebuilds: -1, initiallyBuilt: false, automatic: true },
  { template: 'fx.ChinaPowerPlant', pos: { x: 200, y: 0 }, angleDeg: 90, rebuilds: 0, initiallyBuilt: false, automatic: false },
];
const OBJECTS: HarnessOptions['objects'] = [
  ['fx.ChinaCommandCenter', 2, 1050, 1050], ['fx.Dozer', 2, 1000, 1000], ['fx.PowerPlant', 2, 1100, 1100], ['fx.Barracks', 2, 1000, 1100], ['fx.WarFactory', 2, 1100, 1000],
];
const PLAYERS: HarnessOptions['players'] = [
  { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
  { index: 2, faction: 'fx.AiChina', color: 2, money: 20000, type: 'computer', difficulty: 'normal' },
];
const withScrapPrice: HarnessOptions['patch'] = (r: RulesetInput) => ({
  ...r,
  objects: r.objects.map((o) => (o.id === TANK ? { ...o, components: [...o.components, { key: 'scrapPrice', type: 'scrapPrice', config: { scrap: 500 }, unmapped: [] }] } : o)),
}) as RulesetInput;
const always = script('Always', { subroutine: true, when: [[cond('always')]], then: [] });
const heapTeam: AiTeamDef = teamDef('Heaps', { productionCondition: 'Always', units: [{ template: TANK, min: 1, max: 1 }] });

function scene(scrap: number) {
  const h = harness(def({ buildList: LIST, teams: [heapTeam], scripts: [always] }), { objects: OBJECTS, players: PLAYERS, patch: withScrapPrice });
  h.tick(1);
  const me = h.world.players[2]!;
  me.scrap = scrap;
  return { h, me };
}

describe('AI production and a scrap price', () => {
  it('short of scrap the team is not picked, no train order is sent, and the money is untouched', () => {
    const { h, me } = scene(499);
    const money = me.money;
    h.tick(1500);
    expect(h.ai.teams.selectTeamToBuild()).toBe(false);
    expect(h.ai.teams.buildQueue).toHaveLength(0);
    expect(h.commandsOf('train').filter((c) => c.template === TANK)).toHaveLength(0);
    expect(h.w.of('unitProduced', { template: TANK })).toHaveLength(0);
    expect(me.scrap).toBe(499);
    expect(me.money).toBeGreaterThanOrEqual(money); // no money was spent on the Heavy Tank
  });

  it('with the scrap it queues the unit once, pays the scrap and not the money, and builds it', () => {
    const { h, me } = scene(500);
    h.tick(1500);
    expect(h.commandsOf('train').filter((c) => c.template === TANK)).toHaveLength(1);
    expect(h.w.of('unitProduced', { template: TANK })).toHaveLength(1);
    expect(me.scrap).toBe(0);
  });

  it('a money-priced unit is unchanged: the same team with the Ranger is picked with no scrap at all', () => {
    const h = harness(def({ buildList: LIST, teams: [teamDef('Rangers', { productionCondition: 'Always', units: [{ template: RANGER, min: 1, max: 1 }] })], scripts: [always] }), { objects: OBJECTS, players: PLAYERS, patch: withScrapPrice });
    h.tick(900);
    expect(h.w.of('unitProduced', { template: RANGER }).length).toBeGreaterThan(0);
  });
});
