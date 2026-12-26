// The map library of the command line, for `npm run scenario -- <file> --map-refs packages/mapkit/cli/mapRefs.ts` (gen.scenario/6, docs/plans/maps-2050.md section 8): a scenario
// names its map by `{ ref, logicHash }`; this resolves `ref` to a committed core map (content/maps/core/<slug>/), compiles it with its palette and returns the sim's map and the
// logicHash the compiler computed. The scenario runner (`refMapBuilder`) compares that hash to the recorded one and refuses a difference, naming both.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fromMapPack } from '@threat-command/sim';
import type { LibraryMap } from '@threat-command/sim';
import { compile, decodeFolder } from '../src';
import { loadPalette } from './fixtureHost';

const CORE = fileURLToPath(new URL('../../../content/maps/core/', import.meta.url));
/** Map sources kept beside the scenarios that play them (`content/maps/fixtures/<slug>/`): fixtures of one scenario, not part of the core library. */
const FIXTURE_MAPS = fileURLToPath(new URL('../../../content/maps/fixtures/', import.meta.url));

export default async function resolveMapRef(ref: string): Promise<LibraryMap | null> {
  const roots = [CORE, ...(existsSync(FIXTURE_MAPS) ? [FIXTURE_MAPS] : [])];
  for (const [root, slug] of roots.flatMap((r) => readdirSync(r).map((s) => [r, s] as const))) {
    const dir = join(root, slug);
    let doc: { meta?: { id?: string; requires?: { palette?: string } } };
    try { doc = JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')); } catch { continue; }
    if (doc.meta?.id !== ref) continue;
    const files: Record<string, Uint8Array> = {};
    for (const f of readdirSync(dir)) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(dir, f)));
    const c = await compile(await decodeFolder(files), { palette: loadPalette(doc.meta.requires?.palette ?? 'fixture') });
    return { source: fromMapPack(c.mapInput()), logicHash: c.logicHash };
  }
  return null;
}
