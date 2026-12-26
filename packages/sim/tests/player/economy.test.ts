// The player economy service (Milestone 5 phase 0; plan 3.1, 3.2, 5.2, 6.1; docs/components/player-economy.md).
// WP-A extends this file with the production vectors; the numbers here are typed by hand from the plan and EA's formulas.
import { describe, expect, it } from 'vitest';
import { DEFAULT_GAME_DATA, TEMPLATE_ECONOMY_DEFAULTS, buildFrames } from '../../src';
import { makeRankedContent } from '../fixtures/core';
import type { SimContent, SimEvent, TemplateDef, UpgradeDef } from '../../src';
import { makeWorld } from '../fixtures/core';

const ofType = <T extends SimEvent['type']>(events: readonly SimEvent[], type: T): Extract<SimEvent, { type: T }>[] =>
  events.filter((e): e is Extract<SimEvent, { type: T }> => e.type === type);
const P = { x: 0, y: 0, z: 0 };
const SPEED = { penaltyModifier: 1, min: 0.5, max: 0.8 };

const withPower = (production: number, consumption: number, gameData: Partial<SimContent['gameData']> = {}) => {
  const templates = [
    ...(production > 0 ? [{ id: 'plant', components: [], energy: { production, bonus: 0 } }] : []),
    ...(consumption > 0 ? [{ id: 'sink', components: [], energy: { production: -consumption, bonus: 0 } }] : []),
  ];
  const w = makeWorld({ templates, content: makeRankedContent(templates, gameData) });
  if (production > 0) w.create('plant', 1, P, 0);
  if (consumption > 0) w.create('sink', 1, P, 0);
  return w;
};
const unit = (sec: number): TemplateDef => ({ ...TEMPLATE_ECONOMY_DEFAULTS, id: 'u', index: 0, kinds: ['vehicle'], geometry: { shape: 'sphere', majorRadius: 1, minorRadius: 1, height: 1 }, layer: 'ground', components: [], cost: { money: 600, buildTimeSec: sec, refund: 0 } });

describe('money', () => {
  it('withdraw refuses (and changes nothing) when short, deposit and withdraw emit moneyChanged', () => {
    const w = makeWorld({ players: [{ index: 1, faction: 'a', color: 1, money: 1000 }] });
    const e = w.services.economy;
    expect(e.canAfford(1, 1000)).toBe(true);
    expect(e.canAfford(1, 1001)).toBe(false);
    expect(e.withdraw(1, 1001, 'build')).toBe(false);
    expect(w.players[1]?.money).toBe(1000);
    expect(e.withdraw(1, 600, 'train')).toBe(true);
    e.deposit(1, 75, 'supply');
    expect(w.players[1]?.money).toBe(475);
    expect(ofType(w.step().events, 'moneyChanged').map((m) => [m.delta, m.balance, m.reason])).toEqual([[-600, 400, 'train'], [75, 475, 'supply']]);
  });
});

describe('supply ratio (EA Energy::getEnergySupplyRatio)', () => {
  it('is production / consumption in float32, and with no consumption the production itself, so 0 / 0 is 0', () => {
    expect(withPower(0, 0).services.economy.supplyRatio(1)).toBe(0);
    expect(withPower(5, 0).services.economy.supplyRatio(1)).toBe(5);
    expect(withPower(10, 5).services.economy.supplyRatio(1)).toBe(2);
    expect(withPower(5, 6).services.economy.supplyRatio(1)).toBe(Math.fround(5 / 6));
    expect(withPower(0, 4).services.economy.supplyRatio(1)).toBe(0);
  });

  it('with the game data\'s zeroPowerFullSpeed a player making and drawing nothing is at full power; a real shortage still is not (2050: Fray has no power and built at half speed)', () => {
    const on = (production: number, consumption: number) => withPower(production, consumption, { zeroPowerFullSpeed: true });
    expect(on(0, 0).services.economy.supplyRatio(1)).toBe(1);
    expect(on(0, 4).services.economy.supplyRatio(1)).toBe(0);
    expect(on(5, 6).services.economy.supplyRatio(1)).toBe(Math.fround(5 / 6));
    expect(on(5, 0).services.economy.supplyRatio(1)).toBe(5);
    expect(withPower(0, 0).content.gameData.zeroPowerFullSpeed).toBe(false); // EA's rule is the default
    expect(withPower(0, 0).services.economy.supplyRatio(1)).toBe(0);
  });
});

describe('build time (ThingTemplate::calcTimeToBuild, float32 per step, plan 3.2)', () => {
  it('plain float arithmetic: 10 s is 300 frames with sufficient power', () => {
    expect(buildFrames(10, 2, SPEED)).toBe(300);
    expect(buildFrames(10, 1, SPEED)).toBe(300);
  });
  it('0 / 0 energy (ratio 0) halves the speed: 600 frames (decision S1, ported as written)', () => {
    expect(buildFrames(10, 0, SPEED)).toBe(600);
  });
  it('5 / 6 is 375 frames and 5 / 7 is 420, where float64 arithmetic gives 374 and 419', () => {
    expect(buildFrames(10, Math.fround(5 / 6), SPEED)).toBe(375);
    expect(buildFrames(10, Math.fround(5 / 7), SPEED)).toBe(420);
    // the float64 figures, so a reader sees what the float32 steps change
    expect(Math.trunc(300 / (0.8 + 0 * 1))).toBe(375);
    expect(Math.trunc(300 / (5 / 7))).toBe(420); // exact division gives 420.0000000000000; the float32 steps are what pin the vector
  });
  it('a 5 s dozer takes 150 frames, 2.1 s takes 62 (float32 of the seconds), 0 s takes 0', () => {
    expect(buildFrames(5, 3, SPEED)).toBe(150);
    expect(buildFrames(2.1, 3, SPEED)).toBe(62);
    expect(buildFrames(0, 3, SPEED)).toBe(0);
  });
  it('the service uses the world power: with the stock game data, 10 s with no power plant and no consumer takes 600', () => {
    expect(withPower(0, 0).services.economy.calcTimeToBuild(1, unit(10))).toBe(600);
    expect(withPower(5, 1).services.economy.calcTimeToBuild(1, unit(10))).toBe(300);
    expect(withPower(5, 6).services.economy.calcTimeToBuild(1, unit(10))).toBe(375);
  });
  it('an upgrade ignores the power state: seconds * 30, no penalty (Upgrade.cpp:167)', () => {
    const up: UpgradeDef = { id: 'u', type: 'object', cost: { money: 500, buildTimeSec: 20 }, builtin: false };
    expect(withPower(0, 4).services.economy.calcTimeToBuild(1, up)).toBe(600);
  });
  it('the cost is the template cost', () => {
    expect(withPower(0, 0).services.economy.calcCostToBuild(1, unit(10))).toBe(600);
  });
});

describe('radar', () => {
  it('counts add and remove; a brown-out hides the radar unless a disable-proof one is owned', () => {
    const w = makeWorld({ templates: [{ id: 'sink', components: [], energy: { production: -1, bonus: 0 } }] });
    const e = w.services.economy;
    expect(e.hasRadar(1)).toBe(false);
    e.addRadar(1, false, true);
    expect(e.hasRadar(1)).toBe(true);
    const sink = w.create('sink', 1, P, 0); // consumption 1, production 0: brown-out
    expect(e.hasRadar(1)).toBe(false);
    e.addRadar(1, true, true);
    expect(e.hasRadar(1)).toBe(true); // disable-proof radar ignores the brown-out
    e.addRadar(1, true, false);
    expect(e.hasRadar(1)).toBe(false);
    w.destroy(sink.id);
    expect(e.hasRadar(1)).toBe(true);
    expect(ofType(w.step().events, 'radarChanged').map((r) => r.hasRadar)).toEqual([true, false, true, false, true]);
  });
});

describe('ranks and skill points (a five-rank table: 0, 800, 1500, 2500, 5000; purchase points 1, 1, 1, 1, 3)', () => {
  const rankedWorld = () => makeWorld({ content: makeRankedContent() });
  it('start at rank 1 with one purchase point and the rank-1 science', () => {
    const w = rankedWorld();
    expect(w.players[1]).toMatchObject({ rankLevel: 1, skillPoints: 0, sciencePurchasePoints: 1 });
    expect(w.players[1]?.sciences.has('fx.Rank1')).toBe(true);
    expect(w.players[0]?.sciences.size).toBe(0);
  });

  it('rank up at each threshold, granting purchase points and sciences, and cap at the last rank', () => {
    const w = rankedWorld();
    const e = w.services.economy;
    e.addSkillPoints(1, 800);
    expect(w.players[1]).toMatchObject({ rankLevel: 2, sciencePurchasePoints: 2 });
    e.addSkillPoints(1, 5000 - 800 + 100);
    expect(w.players[1]).toMatchObject({ rankLevel: 5, skillPoints: 5000, sciencePurchasePoints: 2 + 1 + 1 + 3 });
    expect(w.players[1]?.sciences.has('fx.Rank5')).toBe(true);
    const events = w.step().events;
    expect(ofType(events, 'rankChanged').map((r) => r.level)).toEqual([2, 3, 4, 5]);
    expect(ofType(events, 'scienceGranted').map((r) => r.science)).toEqual(['fx.Rank2', 'fx.Rank3', 'fx.Rank4', 'fx.Rank5']);
  });

  it('the player modifier scales by ceil', () => {
    const w = rankedWorld();
    w.players[1]!.skillPointsModifier = 1.5;
    w.services.economy.addSkillPoints(1, 3); // ceil(4.5) = 5
    expect(w.players[1]?.skillPoints).toBe(5);
  });

  it('the engine assumes no rank table: DEFAULT_GAME_DATA has none, and a world on it starts at rank 1 with no purchase point and no science', () => {
    expect(DEFAULT_GAME_DATA.ranks).toEqual([]);
    const w = makeWorld();
    expect(w.players[1]).toMatchObject({ rankLevel: 1, sciencePurchasePoints: 0 });
    expect(w.players[1]?.sciences.size).toBe(0);
    w.services.economy.addSkillPoints(1, 9999);
    expect(w.players[1]).toMatchObject({ rankLevel: 1, skillPoints: 0 });
  });
});

describe('player upgrades and sciences', () => {
  it('addPlayerUpgrade records it once and clears the in-production mark; addScience emits once', () => {
    const w = makeWorld();
    w.players[1]!.upgradesInProduction.add('up');
    w.services.economy.addPlayerUpgrade(1, 'up');
    w.services.economy.addPlayerUpgrade(1, 'up');
    expect([...w.players[1]!.upgrades]).toEqual(['up']);
    expect(w.players[1]!.upgradesInProduction.size).toBe(0);
    w.services.economy.addScience(1, 's');
    w.services.economy.addScience(1, 's');
    expect(ofType(w.step().events, 'scienceGranted').filter((e) => e.science === 's')).toHaveLength(1);
  });
});

describe('the player block is hashed (mutation 3 of plan 11.1)', () => {
  const base = makeWorld().hash();
  const mutations: [string, (p: ReturnType<typeof makeWorld>['players'][number]) => void][] = [
    ['money', (p) => { p.money = 1; }],
    ['energyProduction', (p) => { p.energyProduction = 1; }],
    ['energyConsumption', (p) => { p.energyConsumption = 1; }],
    ['brownOut', (p) => { p.brownOut = true; }],
    ['radarCount', (p) => { p.radarCount = 1; }],
    ['radarDisableProofCount', (p) => { p.radarDisableProofCount = 1; }],
    ['radarDisabled', (p) => { p.radarDisabled = true; }],
    ['upgrades', (p) => { p.upgrades.add('x'); }],
    ['upgradesInProduction', (p) => { p.upgradesInProduction.add('x'); }],
    ['sciences', (p) => { p.sciences.add('x'); }],
    ['rankLevel', (p) => { p.rankLevel = 2; }],
    ['skillPoints', (p) => { p.skillPoints = 1; }],
    ['sciencePurchasePoints', (p) => { p.sciencePurchasePoints = 9; }],
    ['skillPointsModifier', (p) => { p.skillPointsModifier = 2; }],
    ['type', (p) => { p.type = 'computer'; }],
  ];
  it('a fresh world is the baseline for every comparison below', () => {
    expect(makeWorld().hash()).toBe(base);
  });
  it.each(mutations)('changing only the %s changes the hash', (_name, mutate) => {
    const w = makeWorld();
    mutate(w.players[1]!);
    expect(w.hash()).not.toBe(base);
  });
});
