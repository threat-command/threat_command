// swap-files.mjs changes a built release in place, so what it must not do matters most: touch an old blob, write before every file is known, or leave no way back.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const TOOL = fileURLToPath(new URL('../swap-files.mjs', import.meta.url));
const sha = (s: string): string => createHash('sha256').update(s).digest('hex');

describe('swap-files', () => {
  let dir: string, release: string, files: string;
  const run = (...args: string[]) => spawnSync(process.execPath, [TOOL, release, files, ...args], { encoding: 'utf8' });
  const index = () => JSON.parse(readFileSync(join(release, 'index.json'), 'utf8')) as { version: string; packs: Record<string, Record<string, { hash: string; size: number; group: string }>>; groups: Record<string, { bytes: number }> };
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'swap-')); release = join(dir, 'release'); files = join(dir, 'files');
    mkdirSync(join(release, 'c'), { recursive: true }); mkdirSync(join(files, 'anims'), { recursive: true });
    const entry = (s: string, group: string) => { writeFileSync(join(release, 'c', sha(s)), s); return { hash: sha(s), size: s.length, group }; };
    writeFileSync(join(release, 'index.json'), JSON.stringify({
      schema: 'gen.content-index/0', version: 'one', groups: { 'unit:Tick': { kind: 'unit', bytes: 12 } },
      packs: { fray: { 'anims/tick.glb': entry('old walk', 'unit:Tick'), 'models/tick.glb': entry('body', 'unit:Tick') }, kiln: { 'models/tick.glb': entry('body', 'unit:Tick') } },
    }));
    writeFileSync(join(files, 'anims/tick.glb'), 'the new walk');
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  it('puts the new file in, counts its bytes, and keeps the old index and blob to go back to', () => {
    const before = readFileSync(join(release, 'index.json'), 'utf8');
    expect(run('two', '--write').status).toBe(0);
    const now = index();
    expect(now.version).toBe('two');
    expect(now.packs.fray?.['anims/tick.glb']).toEqual({ hash: sha('the new walk'), size: 12, group: 'unit:Tick' });
    expect(now.packs.fray?.['models/tick.glb']?.hash).toBe(sha('body'));
    expect(now.groups['unit:Tick']?.bytes).toBe(16); // 12 - 8 + 12
    expect(readFileSync(join(release, 'c', sha('the new walk')), 'utf8')).toBe('the new walk');
    expect(readFileSync(join(release, 'c', sha('old walk')), 'utf8')).toBe('old walk');
    expect(readFileSync(join(release, 'indexes/two.json'), 'utf8')).toBe(readFileSync(join(release, 'index.json'), 'utf8'));
    expect(readFileSync(join(release, 'index.json.bak-one'), 'utf8')).toBe(before);
  });

  it('writes nothing on a dry run, for a version that is there, or for a file that is not in exactly one pack', () => {
    const listing = (): string[] => readdirSync(release, { recursive: true }).map(String).sort();
    const before = listing();
    expect(run('two').stdout).toContain('dry run: one -> two, 1 files');
    expect(run('one', '--write').status).toBe(1);
    mkdirSync(join(files, 'models')); writeFileSync(join(files, 'models/tick.glb'), 'another body');
    const both = run('two', '--write');
    expect(both.status).toBe(1);
    expect(both.stderr).toContain('models/tick.glb is in 2 packs');
    expect(listing()).toEqual(before);
    expect(index().version).toBe('one');
    expect(existsSync(join(release, 'c', sha('the new walk')))).toBe(false);
  });
});
