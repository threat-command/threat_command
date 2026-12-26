// The `fixture` game as an analysis host: the sim's own skirmish fixture ruleset and engine parts (packages/sim/tests/fixtures), the game the map tools run against until
// the 2050 ruleset exists (docs/plans/maps-2050.md: "the fixture palette carries everything to Gate S1"). Node only (reads the repo's content files).

import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { compileContent, createSim } from '@threat-command/sim';
import type { MapSource, SimContent } from '@threat-command/sim';
import type { MapBiomeV0, MapPaletteV0 } from '@threat-command/packs';
import type { AnalysisHost } from '../src/analyze';
import { skirmishParts, skirmishRuleset } from '../../sim/tests/fixtures/skirmishEngine';

const repo = (rel: string): string => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));

export const loadPalette = (id: string): MapPaletteV0 => JSON.parse(readFileSync(repo(`content/maps/palettes/${id}.json`), 'utf8')) as MapPaletteV0;
/** A biome by its id: the file named like the id (u2050.temperate.json), else the file of its namespace (generic.temperate is in generic.json). */
export const loadBiome = (id: string): MapBiomeV0 => JSON.parse(readFileSync(repo(`content/maps/biomes/${existsSync(repo(`content/maps/biomes/${id}.json`)) ? id : (id.split('.')[0] ?? id)}.json`), 'utf8')) as MapBiomeV0;

let content: SimContent | null = null;

/** The ruleset's templates, compiled once. */
export function fixtureContent(): SimContent {
  content ??= compileContent(skirmishRuleset());
  return content;
}

export function fixtureHost(): AnalysisHost {
  return {
    world(map: MapSource) {
      const c = fixtureContent();
      const parts = skirmishParts(map, c);
      const world = createSim({
        seed: 1, content: parts.content ?? c, map,
        players: [
          { index: 1, faction: 'fx.AiUsa', color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
          { index: 2, faction: 'fx.AiChina', color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
        ],
        factories: parts.factories, services: parts.services, debugCommands: true,
      });
      parts.bind?.(world);
      return world;
    },
  };
}
