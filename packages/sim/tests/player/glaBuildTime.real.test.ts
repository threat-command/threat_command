// DECISION G-S1 (docs/decisions.md, "GLA phase 0: the G-S1 measurement"): what OUR engine does for a GLA build time under EA's literal 0/0 energy rule. This is a CHARACTERIZATION of the
// rule as written, not a statement that the shipped game does it: solar.io has been asked to time a Rebel in his own game, and when he answers this file moves with the rule (if the real game
// builds GLA at full speed, the rule changes and these numbers become the INI's own). The rule is not changed here.
//
// EA, in the order the engine runs it:
//   Energy::getEnergySupplyRatio   (Common/RTS/Energy.cpp:85-100)  a player with consumption 0 gets its PRODUCTION back as the ratio: GLA has 0 and 0, so 0 (a USA player has the same 0
//                                  until its first power plant);
//   ThingTemplate::calcTimeToBuild (Common/Thing/ThingTemplate.cpp:1548-1600)  ratio 0 -> short 1 -> times LowEnergyPenaltyModifier (1) -> rate 0, bound below by
//                                  MinLowEnergyProductionSpeed (0.5), and above by MaxLowEnergyProductionSpeed (0.8) because the ratio is below 1: rate 0.5; time = frames / rate;
//   ProductionUpdate::update       (Object/Update/ProductionUpdate.cpp:710-723)  percent = framesUnderConstruction / calcTimeToBuild(player), re-asked every frame.
// Skipped without a pack (GEN_PACKS, default the M6b integration pack), a failure under GEN_REAL_REQUIRED=1.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import type { SimEvent } from '../../src';
import { realPacks } from '../../../../tests/realData';

const real = realPacks({ label: 'G-S1 GLA build times', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const rulesDir = join(PACKS, 'zh-rules', 'rules');
const have = existsSync(join(rulesDir, 'objects.json'));

function world() {
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'specialPowers']) {
    const f = join(rulesDir, `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  const content = compileContent(rulesetFromFiles(files));
  const map = flat(120, 120);
  const parts = realParts(map, content);
  const w = createSim({
    seed: 1, content: parts.content ?? content, map, factories: parts.factories, services: parts.services, debugCommands: true,
    players: [
      { index: 1, faction: 'zh.FactionGLA', color: 1, money: 20000 },
      { index: 2, faction: 'zh.FactionAmerica', color: 2, money: 20000 },
    ],
  });
  parts.bind?.(w);
  const make = (template: string, owner: number, x: number, y: number) => {
    const o = w.create(template, owner, { x, y, z: 0 }, 0);
    w.buildComplete(o);
    return o;
  };
  return { w, make, content };
}

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('G-S1: build times under the literal 0/0 energy rule', () => {
  it('has the pack', () => {
    expect(have, `no pack at ${PACKS}`).toBe(true);
  });

  it('the game data holds the stock low-energy values the rule reads: penalty modifier 1, minimum rate 0.5, maximum rate 0.8', () => {
    const { w } = world();
    expect([w.gameData.lowEnergyPenaltyModifier, w.gameData.minLowEnergyProductionSpeed, w.gameData.maxLowEnergyProductionSpeed]).toEqual([1, 0.5, 0.8]);
  });

  it('GLA has no power at all (production 0, consumption 0), so the supply ratio is 0', () => {
    const { w, make } = world();
    make('zh.GLACommandCenter', 1, 200, 200);
    make('zh.GLABarracks', 1, 300, 200);
    expect(w.players[1]!.energyProduction).toBe(0);
    expect(w.players[1]!.energyConsumption).toBe(0);
    expect(w.services.economy.supplyRatio(1)).toBe(0);
  });

  it('calcTimeToBuild: every GLA build takes twice its INI time (Rebel 5 s -> 300 frames, Worker 3 s -> 180, Barracks 10 s -> 600, Scud Storm 60 s -> 3,600)', () => {
    const { w, content } = world();
    const t = (id: string) => content.template(id)!;
    const eco = w.services.economy;
    const frames = (id: string) => eco.calcTimeToBuild(1, t(id));
    // the INI times, from the ruleset
    expect([t('zh.GLAInfantryRebel'), t('zh.GLAInfantryWorker'), t('zh.GLABarracks'), t('zh.GLAScudStorm')].map((x) => x.cost.buildTimeSec)).toEqual([5, 3, 10, 60]);
    // x30 frames per second, divided by the rate 0.5
    expect(frames('zh.GLAInfantryRebel')).toBe(300);
    expect(frames('zh.GLAInfantryWorker')).toBe(180);
    expect(frames('zh.GLABarracks')).toBe(600);
    expect(frames('zh.GLAScudStorm')).toBe(3600);
  });

  it('the same rule slows a USA player with no power plant yet, and a power plant gives the INI time back (Ranger 5 s: 300 frames, then 150)', () => {
    const { w, make, content } = world();
    const ranger = content.template('zh.AmericaInfantryRanger')!;
    expect(w.services.economy.calcTimeToBuild(2, ranger)).toBe(300);
    make('zh.AmericaPowerPlant', 2, 400, 400);
    expect(w.players[2]!.energyProduction).toBeGreaterThan(0);
    expect(w.services.economy.calcTimeToBuild(2, ranger)).toBe(150);
  });

  it('measured end to end: a Rebel trained at a Barracks with 20,000 credits takes 300 ticks from the start of production to the unit', () => {
    const { w, make } = world();
    make('zh.GLACommandCenter', 1, 200, 200);
    const barracks = make('zh.GLABarracks', 1, 300, 200);
    w.enqueue({ type: 'train', player: 1, objects: [barracks.id], template: 'zh.GLAInfantryRebel' });
    let started = -1;
    let produced = -1;
    for (let i = 0; i < 400 && produced < 0; i++) {
      for (const e of w.step().events as SimEvent[]) {
        if (e.type === 'productionStarted' && started < 0) started = e.tick;
        if (e.type === 'unitProduced' && produced < 0) produced = e.tick;
      }
    }
    if (process.env.GLA_PRINT === '1') process.stderr.write(`\nG-S1 measured: production started tick ${started}, unit produced tick ${produced}, ${produced - started} ticks\n`);
    expect(started).toBeGreaterThan(0);
    // 300 frames under construction: the first update after the queueing counts 1, the unit exists once the count reaches 300
    expect(produced - started).toBeGreaterThanOrEqual(299);
    expect(produced - started).toBeLessThanOrEqual(301);
  });
});
