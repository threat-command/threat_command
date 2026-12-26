// `assets:fetch` against a local static server: the good path, skip and resume, and the refusals (a damaged download, a damaged cached copy,
// a damaged entry inside an archive whose own checksum is right, and an index that disagrees with SHA256SUMS).
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAssetRelease } from '../pack';
import { ArchiveIntegrityError, fetchAssetRelease, normalizeBase, ReleaseError } from '../fetch';
import { readTar, writeTar } from '../tar';
import type { TarSource } from '../tar';
import { sha, serveDir, writeSyntheticContent, GATE } from './synth';

let root: string;
let rel: string;
const ARCHIVES = ['u-alpha-1.tar', 'u-alpha-2.tar', 'u-beta.tar', 'content-index.tar'];

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'assets-fetch-'));
  const src = join(root, 'content');
  writeSyntheticContent(src, {
    'u-alpha': [
      { path: 'anims/a.glb', text: 'alpha one', pad: 3000, group: 'unit:Alpha' },
      { path: 'models/c.glb', text: 'alpha close', pad: 3000, group: 'closeup:Alpha' },
    ],
    'u-beta': [{ path: 'bindings.json', text: '{"beta":1}', group: 'core' }],
  });
  rel = join(root, 'release');
  await buildAssetRelease({ src, out: rel, licenseFile: null, gate: GATE, requireFingerprint: false, maxPayloadBytes: 3500 });
});
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

let n = 0;
function fresh(): { dest: string; cache: string } {
  n++;
  const dest = join(root, `dest-${n}`);
  return { dest, cache: join(dest, '.downloads') };
}

/** Rewrites release index.json and SHA256SUMS to match the archives in `dir`, so a tampered archive is internally consistent. */
function resign(dir: string): void {
  const idx = JSON.parse(readFileSync(join(dir, 'index.json'), 'utf8'));
  const lines: string[] = [];
  for (const a of idx.archives) {
    const bytes = readFileSync(join(dir, a.name));
    a.bytes = bytes.length;
    a.sha256 = sha(bytes);
    lines.push(`${a.sha256}  ${a.name}\n`);
  }
  writeFileSync(join(dir, 'index.json'), JSON.stringify(idx, null, 2));
  writeFileSync(join(dir, 'SHA256SUMS'), lines.join(''));
}

function copyRelease(to: string): string {
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(rel)) copyFileSync(join(rel, name), join(to, name));
  return to;
}

describe('fetchAssetRelease', () => {
  it('downloads every archive, verifies it, and leaves the content directory exactly as the index names it', async () => {
    const srv = await serveDir(rel);
    try {
      const { dest, cache } = fresh();
      const r = await fetchAssetRelease({ base: srv.base, dest, cache });
      expect(r.applied).toEqual(ARCHIVES);
      expect(r.skipped).toEqual([]);
      const index = JSON.parse(readFileSync(join(dest, 'index.json'), 'utf8'));
      for (const files of Object.values(index.packs) as Record<string, { hash: string; size: number }>[]) {
        for (const f of Object.values(files)) {
          const bytes = readFileSync(join(dest, 'c', f.hash));
          expect(bytes.length).toBe(f.size);
          expect(sha(bytes)).toBe(f.hash);
        }
      }
      expect(existsSync(join(dest, 'LICENSE-ASSETS'))).toBe(true);
      expect(readdirSync(cache)).toEqual([]);
    } finally {
      await srv.close();
    }
  });

  it('a second run skips every archive it already applied and downloads nothing', async () => {
    const srv = await serveDir(rel);
    try {
      const { dest, cache } = fresh();
      await fetchAssetRelease({ base: srv.base, dest, cache });
      const before = srv.requests.filter((q) => q.path.endsWith('.tar')).length;
      const r = await fetchAssetRelease({ base: srv.base, dest, cache });
      expect(r.applied).toEqual([]);
      expect(r.skipped).toEqual(ARCHIVES);
      expect(srv.requests.filter((q) => q.path.endsWith('.tar')).length).toBe(before);
    } finally {
      await srv.close();
    }
  });

  it('refuses a download whose bytes do not match the release SHA-256, removes it, and writes no index.json', async () => {
    const srv = await serveDir(rel, (name) => name === 'u-alpha-1.tar');
    try {
      const { dest, cache } = fresh();
      await expect(fetchAssetRelease({ base: srv.base, dest, cache })).rejects.toThrow(ArchiveIntegrityError);
      await expect(fetchAssetRelease({ base: srv.base, dest, cache })).rejects.toThrow(/u-alpha-1\.tar: SHA-256 .* does not match/);
      expect(existsSync(join(dest, 'index.json'))).toBe(false);
      expect(existsSync(join(cache, 'u-alpha-1.tar'))).toBe(false);
      expect(existsSync(join(cache, 'u-alpha-1.tar.part'))).toBe(false);
      expect(existsSync(join(dest, '.assets-state.json'))).toBe(false);
    } finally {
      await srv.close();
    }
  });

  it('resumes a partial download with a Range request and verifies the whole', async () => {
    const srv = await serveDir(rel);
    try {
      const { dest, cache } = fresh();
      mkdirSync(cache, { recursive: true });
      const full = readFileSync(join(rel, 'u-beta.tar'));
      writeFileSync(join(cache, 'u-beta.tar.part'), full.subarray(0, 700));
      await fetchAssetRelease({ base: srv.base, dest, cache });
      const ranged = srv.requests.find((q) => q.path === '/u-beta.tar' && q.range !== undefined);
      expect(ranged?.range).toBe('bytes=700-');
      expect(existsSync(join(dest, 'index.json'))).toBe(true);
    } finally {
      await srv.close();
    }
  });

  it('re-downloads a cached archive whose bytes were damaged, instead of unpacking it', async () => {
    const srv = await serveDir(rel);
    try {
      const { dest, cache } = fresh();
      mkdirSync(cache, { recursive: true });
      const bytes = Buffer.from(readFileSync(join(rel, 'u-beta.tar')));
      bytes[bytes.length - 2000] ^= 0x01;
      writeFileSync(join(cache, 'u-beta.tar'), bytes);
      const logs: string[] = [];
      const r = await fetchAssetRelease({ base: srv.base, dest, cache, log: (l) => logs.push(l) });
      expect(logs.some((l) => /does not match its SHA-256; downloading it again/.test(l))).toBe(true);
      expect(srv.requests.some((q) => q.path === '/u-beta.tar' && q.method === 'GET')).toBe(true);
      expect(r.applied).toContain('u-beta.tar');
    } finally {
      await srv.close();
    }
  });

  it('refuses an archive whose own SHA-256 is right but whose entry is damaged (the entry check, not the archive check)', async () => {
    const dir = copyRelease(join(root, 'tampered-entry'));
    const entries: { name: string; body: Buffer }[] = [];
    await readTar(join(dir, 'u-beta.tar'), async (e) => {
      const chunks: Buffer[] = [];
      await e.read((c) => { chunks.push(c); });
      entries.push({ name: e.name, body: Buffer.concat(chunks) });
    });
    const blob = entries.find((e) => e.name.startsWith('c/'));
    expect(blob).toBeDefined();
    (blob as { body: Buffer }).body[0] ^= 0x01;
    const staged = join(root, 'tampered-stage');
    mkdirSync(staged, { recursive: true });
    const sources: TarSource[] = entries.map((e) => {
      const p = join(staged, e.name.replace(/\//g, '_'));
      writeFileSync(p, e.body);
      return { name: e.name, from: p, size: e.body.length };
    });
    await writeTar(join(dir, 'u-beta.tar'), sources);
    resign(dir);
    const srv = await serveDir(dir);
    try {
      const { dest, cache } = fresh();
      await expect(fetchAssetRelease({ base: srv.base, dest, cache })).rejects.toThrow(/does not match its SHA-256/);
      expect(existsSync(join(dest, 'index.json'))).toBe(false);
    } finally {
      await srv.close();
    }
  });

  it('refuses a release whose index and SHA256SUMS disagree', async () => {
    const dir = copyRelease(join(root, 'disagree'));
    const sums = readFileSync(join(dir, 'SHA256SUMS'), 'utf8').replace(/^[0-9a-f]/, (c) => (c === '0' ? '1' : '0'));
    writeFileSync(join(dir, 'SHA256SUMS'), sums);
    const srv = await serveDir(dir);
    try {
      const { dest, cache } = fresh();
      await expect(fetchAssetRelease({ base: srv.base, dest, cache })).rejects.toThrow(/disagree on its SHA-256/);
    } finally {
      await srv.close();
    }
  });

  it('the base must be an http or https URL', () => {
    expect(() => normalizeBase('file:///tmp/x')).toThrow(ReleaseError);
    expect(() => normalizeBase('not a url')).toThrow(/not a URL/);
    expect(normalizeBase('https://example.test/2050/v1')).toBe('https://example.test/2050/v1/');
  });
});

describe('normalizeBase', () => {
  it('refuses plain http to another machine and keeps it for this one', () => {
    expect(() => normalizeBase('http://assets.example.org/r/')).toThrow(/must be https/);
    expect(normalizeBase('http://127.0.0.1:7121/r')).toBe('http://127.0.0.1:7121/r/');
    expect(normalizeBase('https://assets.example.org/r')).toBe('https://assets.example.org/r/');
  });
});
