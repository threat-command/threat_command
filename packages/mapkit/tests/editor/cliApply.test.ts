// `npm run map -- apply`: the editor's commands, headless (docs/plans/maps-2050.md 5.2 "The same commands drive tests and agents").
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { compile, decodeFolder, encodeFolder } from '../../src';
import { applyEdits } from '../../src/editor';
import { parseEdits, runApply } from '../../cli/mapApply';
import { folderBytes, firstLight, hill } from './helpers';
import { palette } from '../helpers';

const root = fileURLToPath(new URL('../../../..', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'mapapply-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const edits = { schema: 'gen.map-edits/0', commands: [hill(900, 900, 140), { op: 'object.move', args: { uid: 'o0002', pos: [830, 560] } }, { op: 'meta.set', args: { title: 'Tuned' } }] };

function writeSource(name: string): string {
  const dir = join(tmp, name);
  const files = encodeFolder(firstLight());
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (const [f, b] of Object.entries(files)) writeFileSync(join(dir, f), b);
  return dir;
}

describe('map apply', () => {
  it('applies the commands to a source folder and writes the same result the model gives', async () => {
    const dir = writeSource('a');
    const file = join(tmp, 'a.json');
    writeFileSync(file, JSON.stringify(edits));
    const out = join(tmp, 'a-out');
    const r = await runApply(dir, file, out, palette);
    expect(r.applied).toBe(3);
    const expected = applyEdits(firstLight(), edits.commands as never).folder;
    const written = await decodeFolder(Object.fromEntries(readdirSync(out).map((f) => [f, new Uint8Array(readFileSync(join(out, f)))])));
    expect(folderBytes(written)).toBe(folderBytes(expected));
    expect(r.logicHash).toBe((await compile(expected, { palette })).logicHash);
    expect(r.logicHash).not.toBe((await compile(firstLight(), { palette })).logicHash);
  });

  it('a command that fails stops the run, names the command, and writes nothing', async () => {
    const dir = writeSource('b');
    const before = readFileSync(join(dir, 'map.json'), 'utf8');
    const file = join(tmp, 'b.json');
    writeFileSync(file, JSON.stringify([hill(), { op: 'object.remove', args: { uid: 'nope' } }]));
    await expect(runApply(dir, file, undefined, palette)).rejects.toThrow(/commands\[1\] object\.remove.*no object "nope"/);
    expect(readFileSync(join(dir, 'map.json'), 'utf8')).toBe(before);
  });

  it('refuses a file with an unknown op or a wrong schema', () => {
    expect(() => parseEdits(JSON.stringify([{ op: 'wibble', args: {} }]))).toThrow(/unknown op "wibble"/);
    expect(() => parseEdits(JSON.stringify({ schema: 'other', commands: [] }))).toThrow(/gen\.map-edits\/0/);
  });

  it('is a command of the map tool: `npm run map -- apply` writes the folder in place and prints the hashes', () => {
    const dir = writeSource('c');
    const file = join(tmp, 'c.json');
    writeFileSync(file, JSON.stringify(edits));
    const out = execFileSync('npx', ['tsx', 'packages/mapkit/cli/map.ts', 'apply', dir, file, '--palette', 'fixture'], { shell: process.platform === 'win32', cwd: root, encoding: 'utf8' });
    expect(out).toMatch(/applied 3 commands/);
    expect(out).toMatch(/logicHash [0-9a-f]{64}/);
    expect(JSON.parse(readFileSync(join(dir, 'map.json'), 'utf8')).meta.title).toBe('Tuned');
  }, 60_000);
});
