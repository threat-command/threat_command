// A world on the real ruleset for WP-C's real-data tests (skipped when no pack is present; GEN_MAPS_PACKS points at an import made with
// `npm run gen -- import --data "$GEN_ZH_DATA" --out <dir> --profile stock`; GEN_REAL_REQUIRED=1 turns "no pack" into a failure).
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import type { SimObject, World } from '../../src';
import { compileContent, createSim, flat, realParts, rulesetFromFiles } from '../../src';
import { PACKS_DIR } from './stock';

export const RULES_DIR = join(PACKS_DIR, 'zh-rules', 'rules');
/** The `schema` of the objects file (its first lines), or null when there is no pack. WP-C's data (containers, healers, crates) is `gen.rules/2`. */
function rulesSchema(): string | null {
  const file = join(RULES_DIR, 'objects.json');
  if (!existsSync(file)) return null;
  const fd = openSync(file, 'r');
  try {
    const head = Buffer.alloc(120);
    readSync(fd, head, 0, 120, 0);
    return /"schema":\s*"([^"]+)"/.exec(head.toString('utf8'))?.[1] ?? null;
  } finally {
    closeSync(fd);
  }
}

/** True for a `gen.rules/2` or newer pack (the importer has moved on to /6; WP-C needs the data from /2 up); an older pack is treated as no pack (and is an error when real data is required). */
export const haveRealRules = Number(/^gen\.rules\/(\d+)$/.exec(rulesSchema() ?? '')?.[1] ?? 0) >= 2;
if (!haveRealRules && process.env.GEN_REAL_REQUIRED === '1') throw new Error(`no gen.rules/2+ zh-rules pack under ${PACKS_DIR} (GEN_MAPS_PACKS; found ${String(rulesSchema())})`);

export interface RealWorld {
  world: World;
  make(template: string, owner: number, x?: number, y?: number): SimObject;
}

/** `edit` may change the loaded rules files before they are compiled (a test pointing a unit at other data). */
export function realWorld(seed: number, edit?: (files: Record<string, { entries: unknown[] }>) => void): RealWorld {
  const files: Record<string, { entries: unknown[] }> = {};
  for (const kind of ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions']) {
    const f = join(RULES_DIR, `${kind}.json`);
    if (existsSync(f)) files[kind] = JSON.parse(readFileSync(f, 'utf8')) as { entries: unknown[] };
  }
  edit?.(files);
  const content = compileContent(rulesetFromFiles(files));
  const map = flat(120, 80);
  const parts = realParts(map, content);
  const world = createSim({
    seed,
    content: parts.content ?? content,
    map,
    players: [{ index: 1, faction: 'zh.FactionAmerica', color: 1, relations: [{ with: 2, relation: 'enemies' }] }, { index: 2, faction: 'zh.FactionChina', color: 2 }],
    factories: parts.factories,
    services: parts.services,
    debugCommands: true,
  });
  parts.bind?.(world);
  return {
    world,
    make(template, owner, x = 400, y = 400) {
      const o = world.create(template, owner, { x, y, z: 0 }, 0);
      world.buildComplete(o);
      return o;
    },
  };
}
