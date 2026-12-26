// `assets:pack` on a synthetic content directory, with the real EA gate (scripts/release/check-no-ea-data) run over each archive's staged contents.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildAssetRelease, PackError } from '../pack';
import { readTar } from '../tar';
import { LICENSE_PLACEHOLDER } from '../common';
import { GATE, sha, writeSyntheticContent } from './synth';

let root: string;
beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'assets-pack-')); });
afterAll(() => { rmSync(root, { recursive: true, force: true }); });

const sumsOf = (dir: string): Map<string, string> => new Map(
  readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n').map((l) => { const [h, n] = l.split('  '); return [n ?? '', h ?? ''] as const; }),
);

function packs(): Parameters<typeof writeSyntheticContent>[1] {
  return {
    'u-alpha': [
      { path: 'anims/a.glb', text: 'alpha animation one', pad: 4000, group: 'unit:Alpha' },
      { path: 'anims/b.glb', text: 'alpha animation two', pad: 4000, group: 'unit:Alpha' },
      { path: 'models/c.glb', text: 'alpha closeup', pad: 9000, group: 'closeup:Alpha' },
    ],
    'u-beta': [{ path: 'bindings.json', text: '{"beta":true}', group: 'core' }],
  };
}

describe('buildAssetRelease', () => {
  it('writes per-pack archives, SHA256SUMS and index.json that agree with each other and with the archives', async () => {
    const src = join(root, 'src-ok');
    writeSyntheticContent(src, packs());
    const out = join(root, 'out-ok');
    const logs: string[] = [];
    const release = await buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false, log: (l) => logs.push(l) });
    expect(release.archives.map((a) => a.name)).toEqual(['u-alpha.tar', 'u-beta.tar', 'content-index.tar']);
    const sums = sumsOf(out);
    for (const a of release.archives) {
      const bytes = readFileSync(join(out, a.name));
      expect(a.bytes).toBe(bytes.length);
      expect(a.sha256).toBe(sha(bytes));
      expect(sums.get(a.name)).toBe(a.sha256);
    }
    expect(sums.size).toBe(release.archives.length);
    const onDisk = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
    expect(onDisk.packs).toEqual({ 'u-alpha': ['u-alpha.tar'], 'u-beta': ['u-beta.tar'] });
    expect(onDisk.version).toBe('2026.12.01-1');
    expect(readdirSync(out).sort()).toEqual(['SHA256SUMS', 'content-index.tar', 'index.json', 'u-alpha.tar', 'u-beta.tar']);
    expect(logs.some((l) => /release 2026\.12\.01-1: 3 archives/.test(l))).toBe(true);
  });

  it('puts PROVENANCE first, lists every entry with its SHA-256, and carries the placeholder licence when none is in the repository', async () => {
    const src = join(root, 'src-prov');
    writeSyntheticContent(src, packs());
    const out = join(root, 'out-prov');
    await buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false });
    const names: string[] = [];
    let prov: { entries: { path: string; sha256: string; size: number }[]; license: { source: string }; archive: string } | null = null;
    const bodies = new Map<string, Buffer>();
    await readTar(join(out, 'u-alpha.tar'), async (e) => {
      names.push(e.name);
      const chunks: Buffer[] = [];
      await e.read((c) => { chunks.push(c); });
      const body = Buffer.concat(chunks);
      bodies.set(e.name, body);
      if (e.name === 'PROVENANCE.json') prov = JSON.parse(body.toString('utf8'));
    });
    expect(names[0]).toBe('PROVENANCE.json');
    expect(names).toContain('LICENSE-ASSETS');
    expect(bodies.get('LICENSE-ASSETS')?.toString('utf8')).toBe(LICENSE_PLACEHOLDER);
    const p = prov as unknown as { entries: { path: string; sha256: string; size: number }[]; license: { source: string }; archive: string };
    expect(p.archive).toBe('u-alpha.tar');
    expect(p.license.source).toBe('placeholder');
    expect(p.entries.map((e) => e.path).sort()).toEqual(names.slice(1).sort());
    for (const en of p.entries) {
      const body = bodies.get(en.path);
      expect(body?.length).toBe(en.size);
      expect(createHash('sha256').update(body ?? Buffer.alloc(0)).digest('hex')).toBe(en.sha256);
    }
    const release = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8'));
    expect(release.license.source).toBe('placeholder');
  });

  it('uses the repository licence file when one is given', async () => {
    const src = join(root, 'src-lic');
    writeSyntheticContent(src, packs());
    const lic = join(root, 'LICENSE-ASSETS-test');
    writeFileSync(lic, 'CC BY-NC-SA 4.0 test text\n');
    const out = join(root, 'out-lic');
    const release = await buildAssetRelease({ src, out, licenseFile: lic, gate: GATE, requireFingerprint: false });
    expect(release.license.source).toBe('repository');
    let body = '';
    await readTar(join(out, 'u-beta.tar'), async (e) => {
      if (e.name !== 'LICENSE-ASSETS') return;
      const chunks: Buffer[] = [];
      await e.read((c) => { chunks.push(c); });
      body = Buffer.concat(chunks).toString('utf8');
    });
    expect(body).toBe('CC BY-NC-SA 4.0 test text\n');
  });

  it('splits a pack over the payload limit into numbered archives, each under the limit', async () => {
    const src = join(root, 'src-split');
    writeSyntheticContent(src, packs());
    const out = join(root, 'out-split');
    const release = await buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false, maxPayloadBytes: 9500 });
    const alpha = release.archives.filter((a) => a.pack === 'u-alpha');
    expect(alpha.length).toBeGreaterThan(1);
    expect(release.packs['u-alpha']).toEqual(alpha.map((a) => a.name));
    for (const a of release.archives) expect(a.bytes).toBeLessThan(2 * 1024 ** 3);
    // every blob of the index is in exactly one archive
    const held = new Set<string>();
    for (const a of release.archives) {
      await readTar(join(out, a.name), async (e) => { if (e.name.startsWith('c/')) held.add(e.name.slice(2)); });
    }
    const index = JSON.parse(readFileSync(join(src, 'index.json'), 'utf8'));
    const want = new Set<string>();
    for (const files of Object.values(index.packs) as Record<string, { hash: string }>[]) for (const f of Object.values(files)) want.add(f.hash);
    expect([...held].sort()).toEqual([...want].sort());
    expect(readdirSync(out).some((n) => n === '.stage' || n.endsWith('.part'))).toBe(false);
  });

  it('refuses a blob whose bytes do not hash to its name, and writes no release index', async () => {
    const src = join(root, 'src-badblob');
    writeSyntheticContent(src, packs());
    const index = JSON.parse(readFileSync(join(src, 'index.json'), 'utf8'));
    const hash = index.packs['u-beta']['bindings.json'].hash;
    writeFileSync(join(src, 'c', hash), 'tampered\n');
    const size = statSync(join(src, 'c', hash)).size;
    index.packs['u-beta']['bindings.json'].size = size;
    writeFileSync(join(src, 'index.json'), JSON.stringify(index));
    const out = join(root, 'out-badblob');
    await expect(buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false })).rejects.toThrow(/hash to .* Refusing to ship/);
    expect(readdirSync(out).includes('index.json')).toBe(false);
  });

  it('refuses an archive whose contents the EA gate flags (a BIG archive signature) and writes no tar for it', async () => {
    const src = join(root, 'src-ea');
    const files = packs();
    files['u-beta'] = [{ path: 'looks/like.big', text: 'BIGF', pad: 2048, group: 'core' }];
    writeSyntheticContent(src, files);
    const out = join(root, 'out-ea');
    await expect(buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false })).rejects.toThrow(PackError);
    await expect(buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false })).rejects.toThrow(/EA gate refused.*BIG archive/s);
    expect(readdirSync(out).some((n) => n === 'u-beta.tar')).toBe(false);
  });

  it('with the fingerprint required and no install given, refuses to run (GEN_ZH_DATA unset)', async () => {
    const src = join(root, 'src-fp');
    writeSyntheticContent(src, packs());
    const saved = process.env.GEN_ZH_DATA;
    delete process.env.GEN_ZH_DATA;
    try {
      await expect(buildAssetRelease({ src, out: join(root, 'out-fp'), licenseFile: null, gate: GATE, requireFingerprint: true })).rejects.toThrow(/fingerprint/);
    } finally {
      if (saved !== undefined) process.env.GEN_ZH_DATA = saved;
    }
  });

  it('refuses an output directory inside the source, and one holding files this tool did not write', async () => {
    const src = join(root, 'src-guard');
    writeSyntheticContent(src, packs());
    await expect(buildAssetRelease({ src, out: join(src, 'rel'), licenseFile: null, gate: GATE, requireFingerprint: false })).rejects.toThrow(/inside the source/);
    const out = join(root, 'out-guard');
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, 'notes.txt'), 'mine');
    await expect(buildAssetRelease({ src, out, licenseFile: null, gate: GATE, requireFingerprint: false })).rejects.toThrow(/did not write/);
    expect(readFileSync(join(out, 'notes.txt'), 'utf8')).toBe('mine');
  });
});
