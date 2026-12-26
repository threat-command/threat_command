// The ship step and the map props (docs/plans/map-props-art.md 0): a props pack (props.json, gen.prop-pack/0) ships one `prop:<Name>` group per template, its unit entry carries
// the texture `family`, a glb two folders down names its textures `../../textures/`, and `--base` builds a scratch release over a shipped one. Logic tests need nothing; the
// end-to-end group runs the real gltfpack on a synthetic pack built here (no real content).
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ContentIndexV0 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildContentIndex, unresolvedPaths } from '../contentIndex';
import { validateShipConfig } from '../config';
import type { ShipConfig } from '../config';
import { parseGlb, writeGlb } from '../glb';
import { findGltfpack, GLTFPACK_VERSION } from '../gltfpackBinary';
import { textureUri } from '../packModel';
import { buildRelease, mergeBase, propFilesOf, propGroupOf } from '../release';
import { verifyDirectory } from '../ship';
import { noisePng, tankGlb, writeSyntheticPack } from './synth';

const CONFIG: ShipConfig = validateShipConfig(JSON.parse(readFileSync(new URL('../ship.config.json', import.meta.url), 'utf8')));
const enc = (o: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(o));

/** A prop glb: the synthetic unit model without its team-paint flags (props have none), its node named after the part. */
function propGlb(images: Uint8Array[], part: string, windowMask?: string): Uint8Array {
  const g = parseGlb(tankGlb({ images, mask: 'unused', name: part }));
  return writeGlb({ ...g.json, materials: (g.json.materials ?? []).map((m) => ({ ...m, name: 'prop:test', extras: windowMask === undefined ? {} : { gen: { windowMask } } })) }, g.bin);
}

/** A props pack: a tree with two variants and a far level of detail (one atlas shared by all three), and a bridge kit of two pieces. */
function writePropPack(root: string): string {
  const dir = join(root, 'u2050-props');
  mkdirSync(join(dir, 'models/prop'), { recursive: true });
  mkdirSync(join(dir, 'models/bridge'), { recursive: true });
  const atlas = [noisePng(16, 16, 31), noisePng(16, 16, 32), noisePng(16, 16, 33)];
  for (const f of ['models/prop/Pine_0.glb', 'models/prop/Pine_1.glb', 'models/prop/Pine_0_far.glb']) writeFileSync(join(dir, f), propGlb(atlas, 'CARDS'));
  const kit = [noisePng(16, 16, 41), noisePng(16, 16, 42), noisePng(16, 16, 43)];
  for (const f of ['models/bridge/Span_Segment_0.glb', 'models/bridge/Span_AbutmentFrom_0.glb']) writeFileSync(join(dir, f), propGlb(kit, 'DECK'));
  writeFileSync(join(dir, 'props.json'), JSON.stringify({ schema: 'gen.prop-pack/0', farFrom: 400, props: {
    'u2050.prop.Pine': { family: 'trees', variants: ['models/prop/Pine_0.glb', 'models/prop/Pine_1.glb'], far: ['models/prop/Pine_0_far.glb'] },
    'u2050.bridge.Span': { family: 'bridge', pieces: { Segment: ['models/bridge/Span_Segment_0.glb'], AbutmentFrom: ['models/bridge/Span_AbutmentFrom_0.glb'] } },
  } }));
  writeFileSync(join(dir, 'pack.json'), JSON.stringify({ schema: 'gen.pack/0', id: 'u2050.props', kind: 'skin', version: '0.0.1', dependencies: [], generator: { name: 'test', version: '0' } }));
  return dir;
}

describe('map props in the ship step: names and paths', () => {
  it('a model two folders down names its textures from the pack root, and the depth of a unit model is unchanged', () => {
    expect(textureUri('a.ktx2')).toBe('../textures/a.ktx2');
    expect(textureUri('a.ktx2', 1)).toBe('../textures/a.ktx2');
    expect(textureUri('a.ktx2', 2)).toBe('../../textures/a.ktx2');
  });

  it('a template downloads as prop:<Name> (the contract), the bridge kit as prop:bridge.Span, and every glb it names ships', () => {
    expect(propGroupOf('u2050.prop.TreePine')).toBe('prop:TreePine');
    expect(propGroupOf('u2050.bridge.Span')).toBe('prop:bridge.Span');
    expect(propFilesOf({ family: 'trees', variants: ['a', 'b'], far: ['c'] })).toEqual(['a', 'b', 'c']);
    expect(propFilesOf({ family: 'bridge', pieces: { Segment: ['s0', 's1'], AbutmentFrom: ['f'] } }).sort()).toEqual(['f', 's0', 's1']);
  });

  it('the verifier follows props.json: a prop glb whose texture path is one folder short is reported, the right one resolves', () => {
    const glbOf = (uri: string): Uint8Array => {
      const g = parseGlb(tankGlb({ images: [noisePng(4, 4, 1)], mask: 'x', name: 'N' }));
      const json = { ...g.json, images: [{ uri }], materials: (g.json.materials ?? []).map((m) => ({ ...m, extras: {} })) };
      const body = enc(json); const pad = (4 - (body.length % 4)) % 4;
      const out = new Uint8Array(12 + 8 + body.length + pad);
      const dv = new DataView(out.buffer);
      dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.length, true); dv.setUint32(12, body.length + pad, true); dv.setUint32(16, 0x4e4f534a, true);
      out.set(body, 20); out.fill(0x20, 20 + body.length);
      return out;
    };
    const index = (uri: string): { index: ContentIndexV0; read: (p: string, path: string) => Uint8Array } => {
      const files = new Map<string, Uint8Array>([['props.json', enc({ schema: 'gen.prop-pack/0', props: { 'u2050.prop.A': { family: 'rocks', variants: ['models/prop/A_0.glb'] } } })], ['models/prop/A_0.glb', glbOf(uri)], ['textures/t.ktx2', new Uint8Array([1, 2, 3])]]);
      const idx = buildContentIndex({ game: 'g', version: '1', engine: '0.1', files: [...files].map(([path, bytes]) => ({ pack: 'u2050-props', path, bytes })), groups: [{ id: 'core', kind: 'core', files: ['u2050-props:props.json'] }, { id: 'prop:A', kind: 'unit', files: ['u2050-props:models/prop/A_0.glb', 'u2050-props:textures/t.ktx2'] }], units: { 'u2050.prop.A': { pack: 'u2050-props', group: 'prop:A', family: 'rocks' } } });
      return { index: idx, read: (_p, path) => files.get(path) as Uint8Array };
    };
    const good = index('../../textures/t.ktx2');
    expect(unresolvedPaths(good.index, good.read)).toEqual([]);
    const bad = index('../textures/t.ktx2');
    expect(unresolvedPaths(bad.index, bad.read)).toEqual(['u2050-props:models/textures/t.ktx2  <- models/prop/A_0.glb image']);
  });

  it('the verifier names a window mask a prop glb asks for and the index lacks, and passes when it is there', () => {
    const glb = propGlb([noisePng(4, 4, 1)], 'N', 'textures/prop/village_windows.png');
    const mk = (withMask: boolean): { index: ContentIndexV0; read: (p: string, path: string) => Uint8Array } => {
      const files = new Map<string, Uint8Array>([['props.json', enc({ schema: 'gen.prop-pack/0', props: { 'u2050.prop.A': { family: 'village', variants: ['models/prop/A_0.glb'] } } })], ['models/prop/A_0.glb', glb]]);
      if (withMask) files.set('textures/prop/village_windows.png', new Uint8Array([9, 9, 9]));
      const idx = buildContentIndex({ game: 'g', version: '1', engine: '0.1', files: [...files].map(([path, bytes]) => ({ pack: 'u2050-props', path, bytes })), groups: [{ id: 'core', kind: 'core', files: ['u2050-props:props.json'] }, { id: 'prop:A', kind: 'unit', files: ['u2050-props:models/prop/A_0.glb'] }], units: { 'u2050.prop.A': { pack: 'u2050-props', group: 'prop:A', family: 'village' } } });
      return { index: idx, read: (_p, path) => files.get(path) as Uint8Array };
    };
    const good = mk(true);
    expect(unresolvedPaths(good.index, good.read).filter((m) => m.includes('windowMask'))).toEqual([]);
    const bad = mk(false);
    expect(unresolvedPaths(bad.index, bad.read)).toEqual(['u2050-props:textures/prop/village_windows.png  <- models/prop/A_0.glb material prop:test windowMask']);
  });

  it('a build over a base keeps the base packs, groups and units, joins both cores, and the new build wins a path both name', () => {
    const file = (h: string, size = 1): { hash: string; size: number } => ({ hash: h.repeat(64).slice(0, 64), size });
    const base: ContentIndexV0 = {
      schema: 'gen.content-index/0', game: '2050', version: 'b', engine: '0.1',
      packs: { 'u2050-argent': { 'pack.json': file('a'), 'models/x.glb': file('b', 10) }, 'u2050-props': { 'props.json': file('c') } },
      groups: { core: { kind: 'core', bytes: 2, files: ['u2050-argent:pack.json', 'u2050-props:props.json'] }, 'unit:u2050.X': { kind: 'unit', bytes: 10, files: ['u2050-argent:models/x.glb'] } },
      units: { 'u2050.X': { pack: 'u2050-argent', group: 'unit:u2050.X' } },
    };
    const next: ContentIndexV0 = {
      schema: 'gen.content-index/0', game: '2050', version: 'n', engine: '0.1',
      packs: { 'u2050-props': { 'props.json': file('d', 3), 'models/prop/P_0.glb': file('e', 5) } },
      groups: { core: { kind: 'core', bytes: 3, files: ['u2050-props:props.json'] }, 'prop:P': { kind: 'unit', bytes: 5, files: ['u2050-props:models/prop/P_0.glb'] } },
      units: { 'u2050.prop.P': { pack: 'u2050-props', group: 'prop:P', family: 'rocks' } },
    };
    const m = mergeBase(next, base);
    expect(m.version).toBe('n');
    expect(Object.keys(m.units).sort()).toEqual(['u2050.X', 'u2050.prop.P']);
    expect(m.units['u2050.prop.P']?.family).toBe('rocks');
    expect(m.groups['unit:u2050.X']).toEqual(base.groups['unit:u2050.X']);
    expect(m.groups['core']?.files).toEqual(['u2050-argent:pack.json', 'u2050-props:props.json']);
    expect(m.packs['u2050-props']?.['props.json']?.hash).toBe(file('d').hash);   // the new build's bytes
    expect(m.groups['core']?.bytes).toBe(1 + 3);
  });
});

const gltfpack = findGltfpack();
describe.skipIf(gltfpack === null)('map props end to end (real gltfpack, synthetic packs)', () => {
  let root: string;
  beforeAll(() => { root = mkdtempSync(join(tmpdir(), 'ship-props-')); });
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });
  const packer = (out: string): { gltfpack: string; gltfpackVersion: string; cacheDir: string; threads: number } => ({ gltfpack: gltfpack as string, gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads: 2 });

  it('a props-only build ships one group per template with its family, the textures resolve two folders up, and a family atlas is one file', async () => {
    const src = join(root, 'src-props'); mkdirSync(src);
    writePropPack(src);
    const out = join(root, 'props-only');
    await buildRelease({ src, out, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', packer: packer(out), log: () => {} });
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);
    expect(index.units['u2050.prop.Pine']).toEqual({ pack: 'u2050-props', group: 'prop:Pine', family: 'trees' });
    expect(index.units['u2050.bridge.Span']?.group).toBe('prop:bridge.Span');
    expect(index.groups['prop:Pine']?.kind).toBe('unit');
    expect(index.groups['core']?.files).toEqual(['u2050-props:pack.json', 'u2050-props:props.json']);
    const glb = parseGlb(new Uint8Array(readFileSync(join(out, 'c', index.packs['u2050-props']?.['models/prop/Pine_1.glb']?.hash as string))));
    const uris = (glb.json.images ?? []).map((i) => i.uri as string);
    expect(uris.length).toBe(3);
    for (const u of uris) expect(u.startsWith('../../textures/')).toBe(true);
    // both variants and the far level of detail embed the same atlas: three texture files for the family, not nine
    const tex = Object.keys(index.packs['u2050-props'] ?? {}).filter((p) => p.startsWith('textures/'));
    expect(tex.length).toBe(6);   // three for the trees, three for the bridge
  }, 120000);

  it('a prop page\'s window mask ships byte for byte (RGBA data, never recoded), and a glb that names one the pack lacks stops the build', async () => {
    const src = join(root, 'src-windows'); mkdirSync(src);
    const dir = writePropPack(src);
    const mask = noisePng(16, 16, 77);                       // stands for the page's RGBA mask: any bytes, which must arrive unchanged
    mkdirSync(join(dir, 'textures/prop'), { recursive: true });
    writeFileSync(join(dir, 'textures/prop/village_windows.png'), mask);
    const atlas = [noisePng(16, 16, 31), noisePng(16, 16, 32), noisePng(16, 16, 33)];
    writeFileSync(join(dir, 'models/prop/Pine_0.glb'), propGlb(atlas, 'CARDS', 'textures/prop/village_windows.png'));
    const out = join(root, 'windows');
    await buildRelease({ src, out, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', packer: packer(out), log: () => {} });
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);
    const entry = index.packs['u2050-props']?.['textures/prop/village_windows.png'];
    expect(entry?.size).toBe(mask.length);
    expect(new Uint8Array(readFileSync(join(out, 'c', entry?.hash as string)))).toEqual(mask);
    expect(index.groups['prop:Pine']?.files).toContain('u2050-props:textures/prop/village_windows.png');
    const glb = parseGlb(new Uint8Array(readFileSync(join(out, 'c', index.packs['u2050-props']?.['models/prop/Pine_0.glb']?.hash as string))));
    expect(glb.json.materials?.[0]?.extras?.gen?.windowMask).toBe('textures/prop/village_windows.png');
    rmSync(join(dir, 'textures/prop/village_windows.png'));
    const out2 = join(root, 'windows-missing');
    await expect(buildRelease({ src, out: out2, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', packer: packer(out2), log: () => {} })).rejects.toThrow();
    writeFileSync(join(dir, 'models/prop/Pine_0.glb'), propGlb(atlas, 'CARDS', '../../outside.png'));
    const out3 = join(root, 'windows-escape');
    await expect(buildRelease({ src, out: out3, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', packer: packer(out3), log: () => {} })).rejects.toThrow(/leaves the pack directory/);
  }, 120000);

  it('--base: the prop build carries the shipped units, and their files are hard links to the base (nothing copied, the base untouched)', async () => {
    const unitSrc = join(root, 'src-units'); mkdirSync(unitSrc);
    writeSyntheticPack(unitSrc);
    const base = join(root, 'base');
    await buildRelease({ src: unitSrc, out: base, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', packer: packer(base), log: () => {} });
    const src = join(root, 'src-props2'); mkdirSync(src);
    writePropPack(src);
    const out = join(root, 'over');
    await buildRelease({ src, out, version: '2', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', base, packer: packer(out), log: () => {} });
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);
    expect(Object.keys(index.units).sort()).toEqual(['u2050.Tank', 'u2050.TankWreck', 'u2050.bridge.Span', 'u2050.prop.Pine']);
    expect(index.groups['core']?.files).toContain('u2050-test:bindings.json');
    const unitHash = index.packs['u2050-test']?.['models/tank_lod1.glb']?.hash as string;
    expect(statSync(join(out, 'c', unitHash)).nlink).toBeGreaterThanOrEqual(2);
    expect(statSync(join(out, 'c', unitHash)).ino).toBe(statSync(join(base, 'c', unitHash)).ino);
  }, 180000);
});
