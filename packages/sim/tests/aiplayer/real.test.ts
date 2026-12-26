// The skirmish AI on the real data (GEN_PACKS, gen.rules/3 pack with maps): the controllers are pure functions of what they read (the guarded view changes nothing) and a game is
// the command log it produced (replaying the logged `source: ai` commands with the controllers off gives the same world hashes). The same two properties
// aiplayer/scenarios.test.ts proves on the fixture, here on Tournament Desert with the stock plans. Skipped when no pack is present, a failure under GEN_REAL_REQUIRED=1.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ScenarioV2 } from '@threat-command/packs/sim';
import type { World } from '../../src';
import { compileContent, logToScenarioCommands, parseScenario, realParts, rulesetFromFiles, runScenario, stockMapBuilder } from '../../src';
import { loadStockMap } from '../../cli/stockMaps';
import { realPacks } from '../../../../tests/realData';

const real = realPacks({ label: 'skirmish AI on Tournament Desert', need: ['zh-rules/rules/objects.json', 'zh-maps/maps/tournament-desert/map.json'] });
const PACKS = real.dir;
const rulesDir = join(PACKS, 'zh-rules', 'rules');
const have = existsSync(join(rulesDir, 'objects.json')) && existsSync(join(PACKS, 'zh-maps', 'maps', 'tournament-desert', 'map.json'));

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('the skirmish AI on Tournament Desert with the stock plans', () => {
  it('the guarded run is the same game as the plain run, and the logged commands replayed with no controller reproduce the world hashes', async () => {
    expect(have, `no pack at ${PACKS}`).toBe(true);
    const files: Record<string, { entries: unknown[] }> = {};
    for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi']) {
      const f = join(rulesDir, `${kind}.json`);
      if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
    }
    const content = compileContent(rulesetFromFiles(files));
    const desert = await loadStockMap(PACKS, 'zh.tournament-desert');
    expect(desert).not.toBeNull();
    const mapBuilder = stockMapBuilder(new Map([['zh.tournament-desert', desert as NonNullable<typeof desert>]]));
    const roster = JSON.parse(readFileSync(new URL('../../../../content/rosters/zh-core-m6.json', import.meta.url), 'utf8')) as { objects: string[]; upgrades: string[] };
    const live = parseScenario(readFileSync(new URL('../../scenarios/zh/m6-a-ai-opening-n.json', import.meta.url), 'utf8')).scenario as ScenarioV2;
    const { hashes: _h, ...bare } = live;
    void _h;
    const sc: ScenarioV2 = { ...bare, roster: { objects: roster.objects, upgrades: roster.upgrades }, run: { maxTicks: 9000 }, expect: [] };
    const opts = { content, parts: realParts, mapBuilder };

    let log: ReturnType<World['commandLog']> = [];
    const plain = runScenario(sc, { ...opts, onTick: (t, w) => { if (t === 9000) log = w.commandLog(); } });
    const guarded = runScenario(sc, { ...opts, guardControllers: true });
    expect(guarded.finalHash).toBe(plain.finalHash);
    expect(guarded.hashes.values).toEqual(plain.hashes.values);

    const aiCommands = log.filter((c) => c.source === 'ai').length;
    expect(aiCommands).toBeGreaterThan(30); // two Normal AIs in two minutes: 46 builds, trains and orders measured
    const index = new Map(sc.players.map((p, i) => [i + 1, p.id]));
    const twin: ScenarioV2 = { ...sc, run: { maxTicks: 9000, controllers: 'off' }, commands: logToScenarioCommands(log, (i) => index.get(i) ?? 'usa') };
    const replay = runScenario(twin, { ...opts, controllers: 'off' });
    expect(replay.hashes.values).toEqual(plain.hashes.values);
    expect(replay.finalHash).toBe(plain.finalHash);
    expect(replay.controllerHashes.every((h) => h === '00000000')).toBe(true);
  }, 300000);
});
