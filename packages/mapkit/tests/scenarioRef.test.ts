// gen.scenario/6 (docs/plans/maps-2050.md section 8, acceptance 3): a scenario names its map by { ref, logicHash }; changing one height sample makes the runner refuse it, naming both hashes.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { validateScenario } from '@threat-command/packs/sim';
import { fromMapPack, mapRefsOf, refMapBuilder, runScenario } from '@threat-command/sim';
import type { LibraryMap } from '@threat-command/sim';
import { compile } from '../src';
import { fixtureContent } from '../cli/fixtureHost';
import { skirmishParts, skirmishRuleset } from '../../sim/tests/fixtures/skirmishEngine';
import { legacyFolderOf as folderOf, palette } from './helpers';

const scenario = JSON.parse(readFileSync(new URL('../scenarios/first-light-ai.json', import.meta.url), 'utf8')) as Record<string, any>;

async function libraryOf(edit?: (h: Uint16Array) => void): Promise<Map<string, LibraryMap>> {
  const f = folderOf(1);
  const folder = edit === undefined ? f : { ...f, height: (() => { const h = f.height.slice(); edit(h); return h; })() };
  const c = await compile(folder, { palette });
  return new Map([['gen.first-light', { source: fromMapPack(c.mapInput()), logicHash: c.logicHash }]]);
}

const run = (maps: Map<string, LibraryMap>, doc = scenario): ReturnType<typeof runScenario> => {
  const parsed = validateScenario(doc);
  expect(parsed.errors).toEqual([]);
  return runScenario(parsed.value as never, { content: fixtureContent(), ruleset: skirmishRuleset(), parts: skirmishParts, mapBuilder: refMapBuilder(maps) });
};

describe('gen.scenario/6: a map by { ref, logicHash }', () => {
  it('the committed scenario validates and names the map the generator makes from seed 1', async () => {
    expect(validateScenario(scenario).ok).toBe(true);
    expect(mapRefsOf(scenario.map)).toEqual([{ ref: 'gen.first-light', logicHash: (await libraryOf()).get('gen.first-light')!.logicHash }]);
  });

  it('a map reference in a document that is not gen.scenario/6 is refused with its path', () => {
    const r = validateScenario({ ...scenario, schema: 'gen.scenario/5' });
    expect(r.errors.map((e) => e.path)).toContain('map.ref');
  });

  it('a malformed ref or hash is refused with its path', () => {
    const bad = validateScenario({ ...scenario, map: { ref: 'Bad Id', logicHash: 'zz' } });
    expect(bad.errors.map((e) => e.path)).toEqual(expect.arrayContaining(['map.ref', 'map.logicHash']));
  });

  it('runs on the library map and every recorded state hash matches (the same hashes the CLI records)', async () => {
    const result = run(await libraryOf());
    expect(result.endTick).toBe(9000);
    expect(result.hashCheck?.ok).toBe(true);
    expect(result.hashes.values.length).toBe(300);
    expect(result.ok).toBe(true);
  }, 120_000);

  it('changing one height sample makes the runner refuse the map, naming both hashes', async () => {
    const good = await libraryOf();
    const edited = await libraryOf((h) => { h[130 * 261 + 130] = (h[130 * 261 + 130] as number) + 256; });
    const recorded = good.get('gen.first-light')!.logicHash;
    const got = edited.get('gen.first-light')!.logicHash;
    expect(got).not.toBe(recorded);
    expect(() => run(edited)).toThrow(new RegExp(`${got}.*${recorded}`));
  });

  it('a map the library does not have is an error naming the ref and the hash it needs', () => {
    expect(() => run(new Map())).toThrow(/map gen\.first-light was not loaded \(the scenario needs logicHash [0-9a-f]{64}\)/);
  });
});
