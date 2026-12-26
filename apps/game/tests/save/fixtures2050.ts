// A 2050 game for the save tests: the committed u2050 ruleset on a generated 4-player map (seed 4242), four Hard AIs (the human slot under autopilot).
import { readFileSync } from 'node:fs';
import { compile, generateMap } from '@threat-command/mapkit';
import type { MapGenSettingsV0, RoadTypesV0 } from '@threat-command/packs';
import type { MapPackInput } from '@threat-command/sim';
import { loadBiome, loadPalette } from '../../../../packages/mapkit/cli/fixtureHost';
import { readU2050Rules } from '../../../../packages/mapkit/cli/u2050Host';
import type { SimSetup, SkirmishSlotSetup } from '../../src/sim/protocol';

export async function setup2050(): Promise<SimSetup> {
  const palette = loadPalette('u2050');
  const roadTypes = JSON.parse(readFileSync(new URL('../../../../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
  const settings: MapGenSettingsV0 = {
    schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 4242, players: 4, size: 'S', biome: 'u2050.temperate', symmetry: 'auto',
    relief: 50, plateaus: 1, cliffs: 40, water: 'none', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3,
  } as MapGenSettingsV0;
  const c = await compile(generateMap({ settings, palette, biome: loadBiome('u2050.temperate'), version: '1.3.0' }), { palette, roadTypes });
  const map = { map: c.map, heights: c.heights, cliffs: c.cliffs } as unknown as MapPackInput;
  const factions = ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionArgent'];
  const slots: SkirmishSlotSetup[] = factions.map((faction, i) => ({ kind: i === 0 ? 'human' : 'ai', difficulty: i === 0 ? null : 'hard', faction, color: i, start: i + 1 }));
  return { kind: 'rules', seed: 61, files: readU2050Rules(), spawns: [], map, skirmish: { faction: factions[0] as string, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, autopilot: 'hard' } };
}

