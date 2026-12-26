// The game setups the save/load measurements play (scripts/measure-replay.ts, scripts/measure-saveload.ts): a generated 4-player 2050 map, or a Zero Hour stock map from a
// packs folder, Hard AIs on every slot (the human slot under autopilot).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { compile, generateMap } from '@threat-command/mapkit';
import type { MapPackInput } from '@threat-command/sim';
import type { RoadTypesV0 } from '@threat-command/packs';
import { loadBiome, loadPalette } from '../packages/mapkit/cli/fixtureHost';
import { readU2050Rules } from '../packages/mapkit/cli/u2050Host';
import type { SimSetup, SkirmishSlotSetup } from '../apps/game/src/sim/protocol';
import { decodePng } from '@threat-command/formats';

async function grey(path: string): Promise<Uint8Array> {
  const img = await decodePng(new Uint8Array(readFileSync(path)));
  const out = new Uint8Array(img.width * img.height);
  for (let i = 0; i < out.length; i++) out[i] = (img.data as Uint8Array)[i * img.channels] as number;
  return out;
}

export async function setup2050(): Promise<SimSetup> {
  const palette = loadPalette('u2050');
  const roadTypes = JSON.parse(readFileSync(new URL('../content/packs/u2050-world/roads.json', import.meta.url), 'utf8')) as RoadTypesV0;
  const settings = {
    schema: 'gen.mapgen-settings/0', generator: 'gen.mapgen/1', seed: 4242, players: 4, size: 'M', biome: 'u2050.temperate', symmetry: 'auto',
    relief: 50, plateaus: 1, cliffs: 40, water: 'none', waterAmount: 30, roads: 'some', resources: 'standard', expansions: 2, tech: 'none', density: 50, lanes: 3,
  } as never;
  const folder = generateMap({ settings, palette, biome: loadBiome('u2050.temperate') });
  const c = await compile(folder, { palette, roadTypes });
  const map: MapPackInput = c.mapInput();
  const factions = ['u2050.FactionArgent', 'u2050.FactionKiln', 'u2050.FactionFray', 'u2050.FactionArgent'];
  const slots: SkirmishSlotSetup[] = factions.map((faction, i) => ({ kind: i === 0 ? 'human' : 'ai', difficulty: i === 0 ? null : 'hard', faction, color: i, start: i + 1 }));
  console.log(`map ${c.id} logicHash ${c.logicHash}, ${c.map.startPositions.length} starts`);
  return { kind: 'rules', seed: 61, files: readU2050Rules(), spawns: [], map, skirmish: { faction: factions[0] as string, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, autopilot: 'hard' } };
}

export async function setupZh(packs: string, slug: string): Promise<SimSetup> {
  const rulesDir = join(packs, 'zh-rules', 'rules');
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi', 'specialPowers']) {
    try { files[kind] = JSON.parse(readFileSync(join(rulesDir, `${kind}.json`), 'utf8')) as { entries: unknown[] }; } catch { /* absent kind */ }
  }
  const dir = join(packs, 'zh-maps', 'maps', slug);
  const doc = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')) as { heights: string; cliffs: string; startPositions: unknown[] };
  const root = join(packs, 'zh-maps');
  const map = { map: doc, heights: await grey(join(root, doc.heights)), cliffs: await grey(join(root, doc.cliffs)) } as unknown as MapPackInput;
  const roster = JSON.parse(readFileSync(new URL('../content/rosters/zh-core-m6.json', import.meta.url), 'utf8')) as { objects: string[]; upgrades: string[] };
  const sides = ['zh.FactionAmerica', 'zh.FactionChina', 'zh.FactionAmerica', 'zh.FactionChina'];
  const n = Math.min(4, doc.startPositions.length);
  const slots: SkirmishSlotSetup[] = sides.slice(0, n).map((faction, i) => ({ kind: i === 0 ? 'human' : 'ai', difficulty: i === 0 ? null : 'hard', faction, color: i, start: i + 1 }));
  console.log(`map zh.${slug}, ${n} players`);
  return { kind: 'rules', seed: 1, files, spawns: [], map, roster, skirmish: { faction: sides[0] as string, start: 1, opponent: { kind: 'none' }, startingCash: 10000, slots, autopilot: 'hard' } };
}

