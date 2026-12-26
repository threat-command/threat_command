// The content compiler at gen.rules/3 (Milestone 6 phase 0 step 3): the skirmish AI, the AIData and vision globals, the parking geometry and the
// roster compile to the sim's shapes; a ruleset from an older pack (no skirmishAi, no aiData, no parkingPlace, no roster) compiles with defaults.
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA, compileContent, rulesetFromFiles } from '../../src';
import { skirmishRoster, skirmishRuleset } from '../fixtures/skirmish';

describe('defaults for a pack that predates Milestone 6', () => {
  const content = compileContent({ objects: [{ id: 'x.A', kinds: ['structure'], components: [] }] });

  it('has no skirmish AI, no roster and the stock AIData and vision values', () => {
    expect(content.skirmishAi.size).toBe(0);
    expect(content.roster).toBeNull();
    expect(content.gameData.ai).toEqual(DEFAULT_GAME_DATA.ai);
    expect(content.gameData.vision).toEqual(DEFAULT_GAME_DATA.vision);
    expect(content.gameData.ai).toMatchObject({ structureTicks: 0, teamTicks: 300, wealthy: 7000, poor: 2000, rebuildDelayTicks: 900, maxRecruitRadius: 500 });
    expect(content.gameData.vision).toEqual({ unlookPersistTicks: 150, fogAlpha: 127, shroudAlpha: 0, shroudColor: [255, 255, 255] });
  });

  it('a template has no parking, zero shroud ranges and no crush levels', () => {
    const t = content.template('x.A')!;
    expect(t.parking).toBeNull();
    expect(t.shroudClearRange).toBe(0);
    expect(t.revealToAllRange).toBe(0);
    expect(t.crush).toBeUndefined();
  });

  it('rulesetFromFiles with no skirmishAi file adds nothing to the ruleset (the content hash of an older pack is unchanged)', () => {
    const files = { objects: { entries: [{ id: 'x.A' }] } };
    expect(rulesetFromFiles(files)).not.toHaveProperty('skirmishAi');
    expect(rulesetFromFiles(files)).not.toHaveProperty('roster');
    expect(compileContent(rulesetFromFiles(files)).contentHash).toBe(compileContent(rulesetFromFiles(files)).contentHash);
  });
});

describe('a gen.rules/3 ruleset', () => {
  const ruleset = skirmishRuleset();
  const content = compileContent(ruleset);

  it('compiles AIData seconds to ticks and keeps the rates and radii', () => {
    expect(content.gameData.ai).toEqual({
      structureTicks: 150, teamTicks: 300, wealthy: 7000, poor: 2000, structuresWealthyRate: 2, structuresPoorRate: 0.6, teamsWealthyRate: 2, teamsPoorRate: 0.6,
      teamResourcesToStart: 0.1, maxRecruitRadius: 500, baseDefenseExtraDistance: 150, rotateBases: false, supplyCenterSafeRadius: 300, rebuildDelayTicks: 900,
      dozerBoredRadiusModifier: 2, crushesInfantry: true,
    });
    expect(content.gameData.vision.unlookPersistTicks).toBe(150); // 5,000 ms
  });

  it('compiles the vision durations: another persist time converts by the same rule as every other ms', () => {
    const c = compileContent({ ...ruleset, gameData: { ...ruleset.gameData, vision: { unlookPersistDurationMs: 2000 } } });
    expect(c.gameData.vision.unlookPersistTicks).toBe(60);
    expect(c.gameData.vision.fogAlpha).toBe(127); // omitted values take the stock default
  });

  it('compiles each faction\'s skirmish AI: build list, teams (frames stay ticks), scripts (seconds become ticks)', () => {
    expect([...content.skirmishAi.keys()].sort()).toEqual(['fx.FactionChina', 'fx.FactionUsa']);
    const usa = content.skirmishAi.get('fx.FactionUsa')!;
    expect(usa.faction).toBe('fx.FactionUsa');
    expect(usa.sideInfo).toEqual({ gatherers: { easy: 1, normal: 2, hard: 2 }, baseDefense: 'fx.Patriot', skillSets: [] });
    expect(usa.buildList.map((b) => [b.template, b.pos.x, b.pos.y, b.angleDeg, b.rebuilds, b.automatic])).toEqual([
      ['fx.CommandCenter', 0, 0, 0, -1, true], ['fx.PowerPlant', 80, 0, 90, 0, false], ['fx.Barracks', 0, 90, 180, 0, false],
    ]);
    expect(usa.teams).toHaveLength(2);
    expect(usa.teams[0]).toMatchObject({ name: 'fx.FactionUsa Wave Infantry', initialIdleTicks: 0, maxInstances: 2, productionCondition: 'Wave launch', genericHooks: ['Wave attack'], recruitable: true });
    expect(usa.teams[1]).toMatchObject({ initialIdleTicks: 30, autoReinforce: true, executeActionsOnCreate: true });
    const escalation = usa.scripts.find((s) => s.name === 'Escalation')!;
    expect(escalation.delayTicks).toBe(300); // every 10 s
    expect(escalation.then).toEqual([{ kind: 'incrementCounter', args: ['_ESCALATION', 1] }]);
    expect(usa.scripts.find((s) => s.name === 'Wave attack')).toMatchObject({ subroutine: true, delayTicks: 0 });
    expect(usa.scripts.find((s) => s.name === 'Wave set')).toMatchObject({ oneShot: true, delayTicks: 150, when: [[{ kind: 'counter', args: ['_ESCALATION', { cmp: 'ge' }, 3] }]] });
    expect(usa.objectLists).toEqual([{ name: 'Defenders', templates: ['fx.Ranger', 'fx.HeavyTank'] }]);
    expect(usa.attackPrioritySets[0]?.entries).toEqual([{ template: 'fx.PowerPlant', priority: 3 }, { template: 'fx.Barracks', priority: 2 }]);
  });

  it('the airfield\'s parkingPlace config is also on the template as parking geometry, with the heal rate per tick', () => {
    const p = content.template('fx.Airfield')!.parking!;
    expect(p).toMatchObject({ rows: 2, cols: 2, hasRunways: true, approachHeight: 50, landingDeckHeightOffset: 0 });
    expect(p.healPerTick).toBeCloseTo(10 / 30, 12);
    expect(p.heliPad).toEqual({ x: 0, y: 0, z: 0 });
    expect(p.runways).toEqual([{ start: { x: -60, y: -30, z: 0 }, end: { x: 60, y: -30, z: 0 } }, { start: { x: -60, y: 30, z: 0 }, end: { x: 60, y: 30, z: 0 } }]);
    expect(p.slots).toHaveLength(4);
    expect(p.slots.map((s) => s.runway)).toEqual([0, 0, 1, 1]);
    expect(p.slots[3]).toEqual({ hangar: { x: 20, y: 10, z: 0 }, parking: { x: 30, y: 20, z: 0 }, prep: { x: -50, y: 30, z: 0 }, runway: 1 });
    expect(content.template('fx.Barracks')!.parking).toBeNull();
  });

  it('keeps the shroud ranges of the object\'s vision block', () => {
    expect(content.template('fx.Airfield')).toMatchObject({ visionRange: 200, shroudClearRange: 200, revealToAllRange: 0 });
  });

  it('the roster is a set pair, absent unless given, and does not change the content hash of a ruleset without one', () => {
    expect(content.roster).toBeNull();
    const withRoster = compileContent({ ...ruleset, roster: skirmishRoster });
    expect(withRoster.roster?.objects.has('fx.HeavyTank')).toBe(true);
    expect(withRoster.roster?.objects.has('fx.Tank')).toBe(false);
    expect(withRoster.roster?.upgrades.size).toBe(2);
    expect(withRoster.contentHash).not.toBe(content.contentHash);
  });

  it('rulesetFromFiles reads a skirmishAi file and a roster', () => {
    const files = { objects: { entries: [{ id: 'x.A' }] }, skirmishAi: { entries: ruleset.skirmishAi ?? [] } };
    const r = rulesetFromFiles(files, skirmishRoster);
    expect(r.skirmishAi).toHaveLength(2);
    expect(compileContent(r).roster?.objects.size).toBe(skirmishRoster.objects.length);
  });
});
