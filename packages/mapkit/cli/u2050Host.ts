// The `u2050` game as a host for the map tools and the headless AI match: the committed 2050 ruleset (`content/packs/u2050-rules`, written by `npm run content`) compiled with the
// engine's real parts, Argent against Kiln. The counterpart of `fixtureHost.ts`; Node only (it reads the repo's content files).
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileContent, createSim, realParts, rulesetFromFiles } from '@threat-command/sim';
import type { EnginePartsProvider, MapSource, SimContent } from '@threat-command/sim';
import type { AnalysisHost } from '../src/analyze';

const repo = (rel: string): string => fileURLToPath(new URL(`../../../${rel}`, import.meta.url));

/** The ids of the two sides the host plays: players alternate, odd numbers Argent, even numbers Kiln. */
export const U2050_SIDES = ['u2050.FactionArgent', 'u2050.FactionKiln'] as const;
export const u2050FactionOf = (player: number): string => (player % 2 === 1 ? U2050_SIDES[0] : U2050_SIDES[1]);

/** All three playable 2050 factions by short name (the balance harness plays any of them against any other); the sub-factions (Kiln: Hammer and so on) are not playable. */
export const U2050_FACTIONS = { Argent: 'u2050.FactionArgent', Kiln: 'u2050.FactionKiln', Fray: 'u2050.FactionFray', NullDirective: 'u2050.FactionNullDirective' } as const;
export type U2050FactionName = keyof typeof U2050_FACTIONS;
export const U2050_FACTION_NAMES = Object.keys(U2050_FACTIONS) as U2050FactionName[];

/** `GEN_U2050_RULES` names another rules folder (the open-map ruleset from `npm run content -- open-pack`: `<out>/content/packs/u2050-rules/rules`); unset it is the committed one. */
export function readU2050Rules(dir = process.env['GEN_U2050_RULES'] ?? repo('content/packs/u2050-rules/rules')): Record<string, { entries: unknown[] }> {
  const files: Record<string, { entries: unknown[] }> = {};
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.json'))) files[f.slice(0, -5)] = JSON.parse(readFileSync(join(dir, f), 'utf8')) as { entries: unknown[] };
  return files;
}

let content: SimContent | null = null;

/** The ruleset's templates, compiled once (no roster: the headless host lets the AI build whatever its plan names). */
export function u2050Content(): SimContent {
  content ??= compileContent(rulesetFromFiles(readU2050Rules() as never));
  return content;
}

export const u2050Parts: EnginePartsProvider = (map, c) => realParts(map, c);

export function u2050Host(): AnalysisHost {
  return {
    world(map: MapSource) {
      const c = u2050Content();
      const parts = u2050Parts(map, c);
      const world = createSim({
        seed: 1, content: parts.content ?? c, map,
        players: [
          { index: 1, faction: U2050_SIDES[0], color: 1, money: 5000, relations: [{ with: 2, relation: 'enemies' }] },
          { index: 2, faction: U2050_SIDES[1], color: 2, money: 5000, type: 'computer', difficulty: 'normal' },
        ],
        factories: parts.factories, services: parts.services, debugCommands: true,
      });
      parts.bind?.(world);
      return world;
    },
  };
}
