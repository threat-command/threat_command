// Fray slice F2 (docs/plans/2050-generals-fray-build.md section 1.2): the scrap factors `scrap.yield`, `scrap.yield.air`, `scrap.strip`, `kit.cost` and `rig.sweep`, on the committed 2050 rules with a hand-built
// player upgrade that names them. Expected numbers are written out: a Ram costs 630 and leaves 157 scrap; a Flak Pod kit costs 100; a War Rig sweeps 20 a second in scans of 15 ticks (10 a scan).
import { describe, expect, it } from 'vitest';
import type { PlayerEffectsDef, SimObject } from '../../src';
import { wreckOf } from '../../src/scrap';
import { u2050World } from '../fixtures/u2050';
import type { RulesFiles, U2050World } from '../fixtures/u2050';

const KILN = 2;
const FRAY = 3;
const TILT = 'test.Upgrade_FrayFactors';
const FLAK_POD = 'u2050.Upgrade_FlakPod';

/** A world where Fray owns a player upgrade holding `factors` (none: the plain world). */
function world(factors?: Record<string, number>): U2050World {
  const effects: PlayerEffectsDef = { factors };
  const edit = (files: RulesFiles): void => {
    (files['upgrades']!.entries as unknown[]).push({ id: TILT, label: TILT, type: 'player', cost: { money: 0, buildTimeSec: 0 }, builtin: true, playerEffects: effects, unmapped: [] });
  };
  const g = u2050World(1, edit);
  if (factors !== undefined) g.world.services.economy.addPlayerUpgrade(FRAY, TILT);
  return g;
}
const wrecks = (g: U2050World): SimObject[] => g.world.objects().filter((o) => o.template.id === 'u2050.Wreck');
/** A Ram of Kiln's dies at (620, 500): a wreck of 157 scrap. */
function ramWreck(g: U2050World): SimObject {
  g.make('u2050.Ram', KILN, 620, 500).slots.body?.kill();
  g.run(2);
  return wrecks(g)[0] as SimObject;
}
const scrapOf = (g: U2050World): number => g.world.players[FRAY]?.scrap ?? 0;

describe('scrap.strip: a Tinker takes perSecond x factor', () => {
  const firstTake = (factors?: Record<string, number>): number => {
    const g = world(factors);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    const w = ramWreck(g);
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [tinker.id], target: w.id });
    g.until(() => scrapOf(g) > 0, 600);
    return scrapOf(g);
  };
  it('20 a second with no factor, 30 under 1.5', () => {
    expect(firstTake()).toBe(20);
    expect(firstTake({ 'scrap.strip': 1.5 })).toBe(30);
  });
});

describe('scrap.yield: the stripping player banks taken x factor and the wreck still empties', () => {
  it('under 1.5 a 100-scrap wreck banks 150, pays 75 money and is gone', () => {
    const g = world({ 'scrap.yield': 1.5 });
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    const w = ramWreck(g);
    wreckOf(w)!.scrap = 100;
    const money0 = g.world.players[FRAY]?.money ?? 0;
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(30 * 8);
    expect(scrapOf(g)).toBe(150);
    expect((g.world.players[FRAY]?.money ?? 0) - money0).toBe(75);
    expect(g.world.get(w.id)).toBeUndefined();
  });

  it('a Bandit delivery at a Chop Shop banks floor(floor(157 x 1.5) x 1.5) = 352', () => {
    const g = world({ 'scrap.yield': 1.5 });
    g.make('u2050.ChopShop', FRAY, 620, 560);
    const bandit = g.make('u2050.Bandit', FRAY, 560, 500);
    const w = ramWreck(g);
    g.world.enqueue({ type: 'towWreck', player: FRAY, objects: [bandit.id], target: w.id });
    g.run(150);
    expect(wreckOf(w)?.towedBy).toBe(bandit.id);
    g.world.enqueue({ type: 'releaseWreck', player: FRAY, objects: [bandit.id] });
    g.run(5);
    expect(g.world.get(w.id)).toBeUndefined();
    expect(scrapOf(g)).toBe(352);
  });
});

describe('scrap.yield.air: an aircraft wreck banks double under 2, a ground wreck does not', () => {
  const banked = (dead: string, factors?: Record<string, number>): number => {
    const g = world(factors);
    const tinker = g.make('u2050.Tinker', FRAY, 560, 500);
    const w = ramWreck(g);
    wreckOf(w)!.scrap = 40;
    wreckOf(w)!.deadTemplate = dead;
    g.world.enqueue({ type: 'gatherScrap', player: FRAY, objects: [tinker.id], target: w.id });
    g.run(30 * 6);
    return scrapOf(g);
  };
  it('a Shrike wreck of 40 banks 80 under 2, 40 with no factor; a Ram wreck of 40 stays 40 under 2', () => {
    expect(banked('u2050.Shrike')).toBe(40);
    expect(banked('u2050.Shrike', { 'scrap.yield.air': 2 })).toBe(80);
    expect(banked('u2050.Ram', { 'scrap.yield.air': 2 })).toBe(40);
  });
});

describe('kit.cost: the refusal check and the charge use the same rounded price', () => {
  const fitWith = (factors: Record<string, number> | undefined, scrap: number): { fitted: boolean; left: number } => {
    const g = world(factors);
    const rattler = g.make('u2050.Rattler', FRAY, 500, 500);
    g.make('u2050.ChopShop', FRAY, 500, 580);
    (g.world.players[FRAY] as { scrap?: number }).scrap = scrap;
    g.run(2);
    g.world.enqueue({ type: 'fitKit', player: FRAY, objects: [rattler.id], kit: FLAK_POD });
    g.run(2);
    return { fitted: rattler.upgrades.has(FLAK_POD), left: scrapOf(g) };
  };
  it('the 100 Flak Pod costs 67 under 0.67 and 100 with no factor', () => {
    expect(fitWith({ 'kit.cost': 0.67 }, 100)).toEqual({ fitted: true, left: 33 });
    expect(fitWith(undefined, 100)).toEqual({ fitted: true, left: 0 });
  });
  it('a player holding 66 is refused under 0.67 and keeps all 66; holding 67 fits it', () => {
    expect(fitWith({ 'kit.cost': 0.67 }, 66)).toEqual({ fitted: false, left: 66 });
    expect(fitWith({ 'kit.cost': 0.67 }, 67)).toEqual({ fitted: true, left: 0 });
  });
});

describe('rig.sweep: a War Rig sweeps perSecond x factor', () => {
  const swept = (factors?: Record<string, number>): number => {
    const g = world(factors);
    g.make('u2050.WarRig', FRAY, 590, 500);
    const w = ramWreck(g);
    g.run(150);
    return 157 - (wreckOf(w)?.scrap ?? 0);
  };
  it('13 a scan under 1.3 against 10: 143 against 110 over eleven scans', () => {
    expect(swept()).toBe(110);
    expect(swept({ 'rig.sweep': 1.3 })).toBe(143);
  });
});
