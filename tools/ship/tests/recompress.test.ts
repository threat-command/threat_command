// The lossless texture re-pack: the levels a decoder sees are the same bytes, the file is smaller, and a release re-packed with it still resolves. Built in the test; no real content.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { constants, zstdCompressSync, zstdDecompressSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import type { ContentIndexV0 } from '@threat-command/packs';
import { parseGlb, writeGlb } from '../glb';
import { recompressKtx2 } from '../recompress';
import { recompressRelease } from '../recompressRelease';

const dirs: string[] = [];
const temp = (): string => { const d = mkdtempSync(join(tmpdir(), 'recompress-')); dirs.push(d); return d; };
afterAll(() => { for (const d of dirs) rmSync(d, { recursive: true, force: true }); });

/** Text-like bytes with structure a higher level finds more of. */
function level(n: number, seed: number): Uint8Array {
  const out = new Uint8Array(n);
  let s = seed;
  for (let i = 0; i < n; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; out[i] = i % 97 < 60 ? (i * 7) % 31 : (s >>> 28); }
  return out;
}

/** A KTX2 with a 24-byte stand-in descriptor and the given levels (level 0 first), stored smallest last-index first as the spec lays them out. */
function ktx2(levels: Uint8Array[], scheme = 2): Uint8Array {
  const packed = levels.map((l) => (scheme === 2 ? new Uint8Array(zstdCompressSync(l, { params: { [constants.ZSTD_c_compressionLevel]: 1 } })) : l));
  const head = 80 + 24 * levels.length + 24;
  const out = new Uint8Array(head + packed.reduce((a, p) => a + p.length, 0));
  const dv = new DataView(out.buffer);
  dv.setUint32(40, levels.length, true);
  dv.setUint32(44, scheme, true);
  out.fill(7, head - 24, head);
  let at = head;
  for (let i = levels.length - 1; i >= 0; i--) {
    out.set(packed[i] as Uint8Array, at);
    dv.setBigUint64(80 + 24 * i, BigInt(at), true);
    dv.setBigUint64(88 + 24 * i, BigInt((packed[i] as Uint8Array).length), true);
    dv.setBigUint64(96 + 24 * i, BigInt((levels[i] as Uint8Array).length), true);
    at += (packed[i] as Uint8Array).length;
  }
  return out;
}

function levelsOf(b: Uint8Array): Uint8Array[] {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  return Array.from({ length: dv.getUint32(40, true) }, (_, i) => {
    const at = Number(dv.getBigUint64(80 + 24 * i, true));
    return new Uint8Array(zstdDecompressSync(b.subarray(at, at + Number(dv.getBigUint64(88 + 24 * i, true)))));
  });
}

const source = [level(60_000, 1), level(15_000, 2), level(16, 3)];

describe('recompressKtx2', () => {
  it('keeps every level byte for byte and the file smaller', async () => {
    const before = ktx2(source);
    const after = await recompressKtx2(before);
    expect(after.length).toBeLessThan(before.length);
    expect(levelsOf(after).map((l) => Buffer.from(l).toString('hex'))).toEqual(source.map((l) => Buffer.from(l).toString('hex')));
    expect([...after.subarray(0, 80)]).toEqual([...before.subarray(0, 80)]);
    expect([...after.subarray(152, 176)]).toEqual(new Array(24).fill(7));
  });
  it('is stable: a second pass changes nothing', async () => {
    const once = await recompressKtx2(ktx2(source));
    expect(await recompressKtx2(once)).toBe(once);
  });
  it('leaves a texture that is not Zstandard-packed alone', async () => {
    const plain = ktx2(source, 0);
    expect(await recompressKtx2(plain)).toBe(plain);
  });
});

describe('recompressRelease', () => {
  const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');

  it('renames the texture, rewrites the model that names it, and leaves the base release as it was', async () => {
    const base = temp();
    const out = temp();
    mkdirSync(join(base, 'c'));
    const tex = ktx2(source);
    const texName = `${sha(tex).slice(0, 16)}.ktx2`;
    const bin = new Uint8Array([1, 2, 3, 4]);
    const glb = writeGlb({ asset: { version: '2.0' }, images: [{ uri: `../textures/${texName}` }] }, bin);
    const mask = new Uint8Array([9, 9, 9]);
    const put = (b: Uint8Array): { hash: string; size: number; group: string } => { writeFileSync(join(base, 'c', sha(b)), b); return { hash: sha(b), size: b.length, group: 'unit:t.Tank' }; };
    const index = {
      schema: 'gen.content-index/0', game: '2050', version: 'v1', engine: '0.1',
      packs: { p: { [`textures/${texName}`]: put(tex), 'models/tank.glb': put(glb), 'textures/tank_team.png': put(mask) } },
      groups: { 'unit:t.Tank': { kind: 'unit', lod: 'game', bytes: tex.length + glb.length + mask.length, files: [`p:textures/${texName}`, 'p:models/tank.glb', 'p:textures/tank_team.png'] } },
      units: { 't.Tank': { pack: 'p', group: 'unit:t.Tank' } },
      build: { gltfpack: '0.22', tool: 'tools/ship' },
    };
    const text = JSON.stringify(index);
    writeFileSync(join(base, 'index.json'), text);

    const r = await recompressRelease(base, out, 'v2');
    expect([r.textures, r.models, r.version]).toEqual([1, 1, 'v2']);
    expect(r.after).toBeLessThan(r.before);
    const next = JSON.parse(readFileSync(join(out, 'index.json'), 'utf8')) as ContentIndexV0;
    const files = next.packs['p'] as Record<string, { hash: string; size: number }>;
    const newPath = Object.keys(files).find((p) => p.endsWith('.ktx2')) as string;
    expect(newPath).not.toBe(`textures/${texName}`);
    const read = (p: string): Uint8Array => new Uint8Array(readFileSync(join(out, 'c', (files[p] as { hash: string }).hash)));
    expect(newPath).toBe(`textures/${sha(read(newPath)).slice(0, 16)}.ktx2`);
    const model = parseGlb(read('models/tank.glb'));
    expect(model.json.images?.[0]?.uri).toBe(`../${newPath}`);
    expect([...(model.bin as Uint8Array)]).toEqual([1, 2, 3, 4]);
    expect(next.groups['unit:t.Tank']?.files).toEqual([`p:${newPath}`, 'p:models/tank.glb', 'p:textures/tank_team.png']);
    expect(next.groups['unit:t.Tank']?.bytes).toBe(Object.values(files).reduce((a, f) => a + f.size, 0));
    expect([...read('textures/tank_team.png')]).toEqual([9, 9, 9]);
    expect(readFileSync(join(base, 'index.json'), 'utf8')).toBe(text);
  });

  it('refuses to write over the base release or reuse its version', async () => {
    const base = temp();
    await expect(recompressRelease(base, base, 'v2')).rejects.toThrow(/new directory/);
    writeFileSync(join(base, 'index.json'), JSON.stringify({ version: 'v2', packs: {} }));
    await expect(recompressRelease(base, temp(), 'v2')).rejects.toThrow(/own version/);
  });
});
