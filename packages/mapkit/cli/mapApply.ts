// `npm run map -- apply <source dir> <edits.json> [--out DIR] [--palette fixture]` (docs/plans/maps-2050.md 5.2): runs a list of editor commands on a map source, headless.
// The same `MapDoc` the editor runs, so an agent that tunes a core map and a person with the mouse use one code path. Nothing is written if a command fails.
//
// edits.json: { "schema": "gen.map-edits/0", "commands": [ { "op": "height.brush", "args": { ... } }, ... ] }  (a bare array of commands also works)
// Without --out the source folder is rewritten in place. Prints the hashes of the result.

import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';
import type { MapPaletteV0 } from '@threat-command/packs';
import { ALL_OPS, applyEdits, compile, decodeFolder, encodeFolder } from '../src';
import type { EditCommand } from '../src';

const deflate = (b: Uint8Array): Uint8Array => new Uint8Array(deflateSync(b, { level: 9 }));

export interface ApplyReport { applied: number; logicHash: string; sourceHash: string; out: string }

/** Reads the edits file (an object with `commands`, or an array). */
export function parseEdits(text: string): EditCommand[] {
  const v = JSON.parse(text) as unknown;
  const list = Array.isArray(v) ? v : (v as { schema?: unknown; commands?: unknown }).commands;
  if (!Array.isArray(v) && (v as { schema?: unknown }).schema !== 'gen.map-edits/0') throw new Error('the edits file is not gen.map-edits/0 (an object with schema and commands) or an array of commands');
  if (!Array.isArray(list)) throw new Error('the edits file has no "commands" array');
  list.forEach((c, i) => {
    const op = (c as { op?: unknown } | null)?.op;
    if (typeof op !== 'string' || !ALL_OPS.includes(op)) throw new Error(`commands[${i}]: unknown op ${JSON.stringify(op)} (the ops are ${ALL_OPS.join(', ')})`);
  });
  return list as EditCommand[];
}

export async function runApply(dir: string, editsFile: string, out: string | undefined, palette: MapPaletteV0): Promise<ApplyReport> {
  const files: Record<string, Uint8Array> = {};
  for (const f of readdirSync(resolve(dir))) if (/\.(json|png)$/.test(f)) files[f] = new Uint8Array(readFileSync(join(resolve(dir), f)));
  const folder = await decodeFolder(files);
  const commands = parseEdits(readFileSync(resolve(editsFile), 'utf8'));
  const result = applyEdits(folder, commands);
  const compiled = await compile(result.folder, { palette });
  const target = resolve(out ?? dir);
  mkdirSync(target, { recursive: true });
  for (const [name, bytes] of Object.entries(encodeFolder(result.folder, { deflate }))) writeFileSync(join(target, name), bytes);
  return { applied: commands.length, logicHash: compiled.logicHash, sourceHash: compiled.sourceHash, out: target };
}
