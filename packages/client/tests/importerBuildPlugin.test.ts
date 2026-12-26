// The importer-build hash the load cache keys on: it moves with any file that decides the cached data, and with nothing else.
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { IMPORTER_BUILD_DIRS, IMPORTER_BUILD_FILES, importerBuildHash } from '../src/dev/importerBuildPlugin';

let root = '';
const put = (rel: string, text: string): void => {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, text);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'gen-build-hash-'));
  for (const d of IMPORTER_BUILD_DIRS) put(`${d}/a.ts`, `export const a = '${d}';\n`);
  for (const f of IMPORTER_BUILD_FILES) put(f, f.endsWith('.json') ? '{}' : 'x');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('importerBuildHash', () => {
  it('is stable for the same sources, and unmoved by a touch that leaves the content alone', () => {
    const h = importerBuildHash(root);
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    expect(importerBuildHash(root)).toBe(h);
    utimesSync(join(root, 'packages/importer/src/a.ts'), new Date(1e12), new Date(1e12));
    expect(importerBuildHash(root)).toBe(h);
  });

  it('moves with an edit under every watched directory and file, and with a new file', () => {
    const h0 = importerBuildHash(root);
    const seen = new Set([h0]);
    for (const d of IMPORTER_BUILD_DIRS) {
      put(`${d}/a.ts`, `export const a = 'edited ${d}';\n`);
      const h = importerBuildHash(root);
      expect(seen.has(h), d).toBe(false);
      seen.add(h);
    }
    put('packages/importer/src/sub/new.ts', 'export {};\n');
    expect(seen.has(importerBuildHash(root))).toBe(false);
    for (const f of IMPORTER_BUILD_FILES) {
      const before = importerBuildHash(root);
      put(f, f.endsWith('.json') ? '{"changed":true}' : 'changed');
      expect(importerBuildHash(root), f).not.toBe(before);
    }
  });

  it('ignores files outside the watched set (tests, the sim, the app)', () => {
    const h = importerBuildHash(root);
    put('packages/importer/tests/x.test.ts', 'it');
    put('packages/sim/src/x.ts', 'sim');
    put('apps/game/src/app.ts', 'app');
    put('packages/importer/src/notes.md', 'only ts and json count');
    expect(importerBuildHash(root)).toBe(h);
  });
});
