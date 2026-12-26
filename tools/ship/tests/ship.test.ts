// DS-1: the ship step. The logic tests need nothing installed; the end-to-end group runs the real gltfpack (npm run ship -- tools) on a synthetic pack built in the test, and skips
// (one stderr line naming the command to fetch gltfpack) when the tool is missing or has no build for this platform; GEN_REAL_REQUIRED=1 turns the skip into a failure.
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { validateContentIndex } from '@threat-command/packs';
import type { ContentIndexV0, SkinBindingsV0, UnitsFileV0 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildContentIndex, integrityProblems, unresolvedPaths } from '../contentIndex';
import { globMatch, maxSizeFor, resolveAll, resolveSetting, uniformConfig, validateShipConfig } from '../config';
import type { ShipConfig } from '../config';
import { imageClasses, parseGlb, writeGlb } from '../glb';
import { findGltfpack, GLTFPACK_VERSION, gltfpackUnsupported } from '../gltfpackBinary';
import { ktx2Info } from '../ktx2';
import { gltfpackArgs } from '../packModel';
import { buildRelease } from '../release';
import { verifyDirectory } from '../ship';
import { tankGlb, noisePng, writeSyntheticPack, writeSyntheticUnits } from './synth';

const CONFIG: ShipConfig = validateShipConfig(JSON.parse(readFileSync(new URL('../ship.config.json', import.meta.url), 'utf8')));
/** The plan's first recommendation (ETC1S colour and attribute maps, UASTC normals): the per-asset mechanism is tested on it, so a class can differ from another. */
const MIXED: ShipConfig = { ...CONFIG, textures: { ...CONFIG.textures, game: { color: { codec: 'etc1s', quality: 8 }, attrib: { codec: 'etc1s', quality: 8 }, normal: { codec: 'uastc', quality: 8 } } }, overrides: [] };
const sha = (b: Uint8Array): string => createHash('sha256').update(b).digest('hex');

describe('ship config: the codec is a per-asset setting', () => {
  it('the shipped defaults are solar.io\'s choice (Q12, 2026-10-21): UASTC for every class, game and close-up', () => {
    expect(resolveAll(CONFIG, 'u2050.Anything', 'game')).toEqual({ color: { codec: 'uastc', quality: 8 }, attrib: { codec: 'uastc', quality: 8 }, normal: { codec: 'uastc', quality: 8 } });
    expect(resolveAll(MIXED, 'u2050.Anything', 'game')).toEqual({ color: { codec: 'etc1s', quality: 8 }, attrib: { codec: 'etc1s', quality: 8 }, normal: { codec: 'uastc', quality: 8 } });
    expect(resolveAll(CONFIG, 'u2050.Anything', 'closeup')).toEqual({ color: { codec: 'uastc', quality: 8 }, attrib: { codec: 'uastc', quality: 8 }, normal: { codec: 'uastc', quality: 8 } });
  });

  it('game textures are capped at 2K and close-ups keep their size (solar.io, 2026-10-25: 2K and 4K look the same at full game zoom)', () => {
    expect(CONFIG.textures.maxSize).toEqual({ game: 2048 });
  });

  it('an override by unit changes that unit only, and the last matching override wins', () => {
    const cfg: ShipConfig = { ...MIXED, overrides: [
      { unit: 'u2050.Sabre', class: 'normal', codec: 'etc1s' },
      { unit: 'u2050.Sa*', lod: 'game', class: 'normal', codec: 'uastc', quality: 3 },
    ] };
    expect(resolveSetting(cfg, 'u2050.Sabre', 'game', 'normal')).toEqual({ codec: 'uastc', quality: 3 });
    expect(resolveSetting(cfg, 'u2050.Sabre', 'closeup', 'normal')).toEqual({ codec: 'etc1s', quality: 8 });
    expect(resolveSetting(cfg, 'u2050.Comet', 'game', 'normal')).toEqual({ codec: 'uastc', quality: 8 });
    expect(resolveSetting(cfg, 'u2050.Sabre', 'game', 'color')).toEqual({ codec: 'etc1s', quality: 8 });
  });

  it('`uniformConfig` sets every class (the Sabre comparison), and the validator refuses an unknown codec', () => {
    expect(resolveAll(uniformConfig(CONFIG, 'uastc'), 'u2050.X', 'game').color.codec).toBe('uastc');
    expect(resolveAll(uniformConfig(CONFIG, 'source'), 'u2050.X', 'game').normal).toEqual({ codec: 'source', quality: 0 });
    expect(resolveAll(uniformConfig(CONFIG, 'mixed'), 'u2050.X', 'game').normal.codec).toBe('uastc');
    expect(() => validateShipConfig({ ...CONFIG, textures: { ...CONFIG.textures, game: { ...CONFIG.textures.game, color: { codec: 'jpeg' } } } })).toThrow(/codec must be one of/);
  });

  it('globMatch matches `*` runs only', () => {
    expect(globMatch('u2050.*', 'u2050.Sabre')).toBe(true);
    expect(globMatch('u2050.S*e', 'u2050.Sabre')).toBe(true);
    expect(globMatch('u2050.Sabre', 'u2050.SabreWreck')).toBe(false);
    expect(globMatch('a.b', 'aXb')).toBe(false); // the dot is a dot
  });
});

describe('gltfpack flags and the glb container', () => {
  it('the flags keep the named nodes, material names and extras, float UVs, and put each class on its codec', () => {
    const a = gltfpackArgs('in.gltf', 'out.gltf', { maxSize: 0, settings: resolveAll(MIXED, 'u', 'game') }, 5).join(' ');
    for (const f of ['-cc', '-kn', '-km', '-ke', '-vtf', '-tj 5', '-tc color,attrib', '-tu normal', '-tq color 8', '-tq normal 8']) expect(a).toContain(f);
    expect(a).not.toContain('-tl');
    const b = gltfpackArgs('in.gltf', 'out.gltf', { maxSize: 1024, settings: resolveAll(uniformConfig(CONFIG, 'etc1s'), 'u', 'game') }, 2).join(' ');
    expect(b).toContain('-tc color,normal,attrib');
    expect(b).not.toContain('-tu');
    expect(b).toContain('-tl 1024');
  });

  it('writeGlb and parseGlb round-trip, pad to 4 bytes, and refuse a file that is not a glb', () => {
    const glb = parseGlb(tankGlb({ images: [noisePng(8, 8, 1), noisePng(8, 8, 2), noisePng(8, 8, 3)], mask: 'textures/m.png', name: 'T' }));
    const again = writeGlb(glb.json, glb.bin);
    expect(again.length % 4).toBe(0);
    const back = parseGlb(again);
    expect(back.json).toEqual(glb.json);
    expect(Array.from(back.bin ?? [])).toEqual(Array.from(glb.bin ?? []));
    expect(() => parseGlb(new Uint8Array(40))).toThrow(/not a binary glTF/);
  });

  it('each image takes the class its material uses it for', () => {
    const glb = parseGlb(tankGlb({ images: [noisePng(8, 8, 1), noisePng(8, 8, 2), noisePng(8, 8, 3)], mask: 'textures/m.png', name: 'T' }));
    expect(Object.fromEntries(imageClasses(glb.json))).toEqual({ 0: 'color', 1: 'normal', 2: 'attrib' });
  });
});

/** An in-memory release: the files of two groups with a texture they share. */
function memoryRelease(): { files: { pack: string; path: string; bytes: Uint8Array }[]; index: ContentIndexV0 } {
  const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
  const glb = tankGlb({ images: [noisePng(8, 8, 1), noisePng(8, 8, 2), noisePng(8, 8, 3)], mask: 'textures/m.png', name: 'T' });
  const parsed = parseGlb(glb);
  parsed.json.images?.forEach((im, i) => { delete im.bufferView; im.uri = `../textures/t${i}.ktx2`; });
  const withUris = writeGlb(parsed.json, parsed.bin);
  const vs = { parts: [{ states: [{ model: 'models/t.glb', animations: [{ asset: 'anims/a.glb' }] }] }] };
  const files = [
    { pack: 'p', path: 'bindings.json', bytes: enc(JSON.stringify({ bindings: { 'u.T': { visualStates: 'visual-states/u.T.json' } } })) },
    { pack: 'p', path: 'visual-states/u.T.json', bytes: enc(JSON.stringify(vs)) },
    { pack: 'p', path: 'models/t.glb', bytes: withUris },
    { pack: 'p', path: 'anims/a.glb', bytes: enc('anim') },
    { pack: 'p', path: 'textures/m.png', bytes: enc('mask') },
    ...[0, 1, 2].map((i) => ({ pack: 'p', path: `textures/t${i}.ktx2`, bytes: enc(`tex${i}`) })),
  ];
  const index = buildContentIndex({
    game: 't', version: '1', engine: '0.1', files,
    groups: [{ id: 'unit:u.T', kind: 'unit', files: files.map((f) => `${f.pack}:${f.path}`) }], units: { 'u.T': { pack: 'p', group: 'unit:u.T' } },
  });
  return { files, index };
}

describe('the content index: every path the game can ask for resolves', () => {
  const read = (files: { pack: string; path: string; bytes: Uint8Array }[]) => (pack: string, path: string): Uint8Array => {
    const f = files.find((x) => x.pack === pack && x.path === path);
    if (f === undefined) throw new Error('missing');
    return f.bytes;
  };

  it('a complete release resolves and verifies', () => {
    const { files, index } = memoryRelease();
    expect(validateContentIndex(index).ok).toBe(true);
    expect(unresolvedPaths(index, read(files))).toEqual([]);
    expect(integrityProblems(index, read(files))).toEqual([]);
  });

  it('a texture dropped from the index is named', () => {
    const { files, index } = memoryRelease();
    delete (index.packs.p as Record<string, unknown>)['textures/t1.ktx2'];
    const missing = unresolvedPaths(index, read(files));
    expect(missing.length).toBe(1);
    expect(missing[0]).toContain('p:textures/t1.ktx2');
    expect(missing[0]).toContain('models/t.glb image');
  });

  it('a model, an animation, a team mask and a visual state dropped from the index are each named', () => {
    for (const [path, why] of [['models/t.glb', 'visual-states/u.T.json model'], ['anims/a.glb', 'animation'], ['textures/m.png', 'teamMask'], ['visual-states/u.T.json', 'binding u.T']] as const) {
      const { files, index } = memoryRelease();
      delete (index.packs.p as Record<string, unknown>)[path];
      const missing = unresolvedPaths(index, read(files));
      expect(missing.some((m) => m.includes(`p:${path}`) && m.includes(why)), `${path}: ${missing.join(' | ')}`).toBe(true);
    }
  });

  it('a file whose bytes changed after indexing is reported', () => {
    const { files, index } = memoryRelease();
    const bad = files.map((f) => (f.path === 'textures/t0.ktx2' ? { ...f, bytes: new TextEncoder().encode('tampered') } : f));
    expect(integrityProblems(index, read(bad)).join('\n')).toMatch(/textures\/t0\.ktx2/);
  });

  it('identical bytes are one hash, a path shipped twice is refused, a group naming a missing file is refused', () => {
    const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
    const idx = buildContentIndex({ game: 't', version: '1', engine: '0.1', files: [{ pack: 'a', path: 'x.bin', bytes: enc('same') }, { pack: 'b', path: 'y.bin', bytes: enc('same') }], groups: [], units: {} });
    expect(idx.packs.a?.['x.bin']?.hash).toBe(idx.packs.b?.['y.bin']?.hash);
    expect(() => buildContentIndex({ game: 't', version: '1', engine: '0.1', files: [{ pack: 'a', path: 'x', bytes: enc('1') }, { pack: 'a', path: 'x', bytes: enc('2') }], groups: [], units: {} })).toThrow(/shipped twice/);
    expect(() => buildContentIndex({ game: 't', version: '1', engine: '0.1', files: [], groups: [{ id: 'g', kind: 'core', files: ['a:nope'] }], units: {} })).toThrow(/not a shipped file/);
  });
});

const gltfpack = findGltfpack();
const shipToolsHint = (): string => gltfpackUnsupported() ?? 'run `npm run ship -- tools` to fetch it';
if (gltfpack === null) {
  const msg = `needs gltfpack ${GLTFPACK_VERSION()}: ${shipToolsHint()}`;
  if (process.env.GEN_REAL_REQUIRED === '1') {
    describe('ship end to end', () => { it(msg, () => { expect(gltfpack).not.toBeNull(); }); });
  } else {
    process.stderr.write(`[real-data] SKIPPED ship end to end: ${msg}
`);
  }
}

describe.skipIf(gltfpack === null)('ship end to end (real gltfpack, synthetic pack)', () => {
  let root: string;
  let srcDir: string;
  let srcHashes: Map<string, string>;
  const run = async (name: string, config: ShipConfig, extra: { closeup?: boolean; layout?: 'hashed' | 'plain' } = {}): Promise<string> => {
    const out = join(root, name);
    await buildRelease({
      src: root, out, version: '1', game: '2050', engine: '0.1', config, closeup: extra.closeup === true, audio: null, jobs: 2, layout: extra.layout ?? 'hashed',
      packer: { gltfpack: gltfpack as string, gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads: 2 }, log: () => {},
    });
    return out;
  };
  const hashTree = (dir: string): Map<string, string> => {
    const m = new Map<string, string>();
    const walk = (d: string): void => { for (const e of readdirSync(d)) { const p = join(d, e); if (statSync(p).isDirectory()) walk(p); else m.set(p, sha(new Uint8Array(readFileSync(p)))); } };
    walk(dir);
    return m;
  };

  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'ship-test-'));
    srcDir = writeSyntheticPack(root).dir;
    srcHashes = hashTree(srcDir);
    // a backup copy beside the pack (u2050-kiln.bak-20261024 went into release 2026.10.24-1 and shipped every unit twice): not a pack
    cpSync(srcDir, join(root, 'u2050-test.bak-1'), { recursive: true });
  });
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });

  const codecOf = (out: string, index: ContentIndexV0, path: string): string => ktx2Info(new Uint8Array(readFileSync(join(out, 'c', index.packs['u2050-test']?.[path]?.hash as string)))).codec;
  const texturesOf = (index: ContentIndexV0, glbPath: string, out: string): string[] => {
    const glb = parseGlb(new Uint8Array(readFileSync(join(out, 'c', index.packs['u2050-test']?.[glbPath]?.hash as string))));
    return (glb.json.images ?? []).map((i) => (i.uri as string).replace('../', ''));
  };

  it('writes a release that verifies, and does not touch the source', async () => {
    const out = await run('default', CONFIG);
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);
    expect(validateContentIndex(index).ok).toBe(true);
    expect(hashTree(srcDir)).toEqual(srcHashes); // READ ONLY: the content belongs to another session
    expect(Object.keys(index.units).sort()).toEqual(['u2050.Tank', 'u2050.TankWreck']);
    expect(Object.keys(index.packs).sort()).toEqual(['u2050-test']);
    expect(index.groups['unit:u2050.Tank']?.kind).toBe('unit');
  });

  it('the shipped codecs put every class on UASTC', async () => {
    const out = await run('default2', CONFIG);
    const { index } = verifyDirectory(out);
    for (const t of texturesOf(index, 'models/tank_lod1.glb', out)) expect(codecOf(out, index, t)).toBe('uastc');
  });

  it('a per-class config: colour and attribute maps ETC1S, normal maps UASTC', async () => {
    const out = await run('mixed', MIXED);
    const { index } = verifyDirectory(out);
    const [color, normal, attrib] = texturesOf(index, 'models/tank_lod1.glb', out) as [string, string, string];
    expect(codecOf(out, index, color)).toBe('etc1s');
    expect(codecOf(out, index, normal)).toBe('uastc');
    expect(codecOf(out, index, attrib)).toBe('etc1s');
  });

  it('an override changes the codec of that asset: the normal map of this unit becomes ETC1S', async () => {
    const cfg: ShipConfig = { ...MIXED, overrides: [{ unit: 'u2050.Tank', lod: 'game', class: 'normal', codec: 'etc1s' }] };
    const out = await run('override', cfg);
    const { index } = verifyDirectory(out);
    const [, normal] = texturesOf(index, 'models/tank_lod1.glb', out) as [string, string];
    expect(codecOf(out, index, normal)).toBe('etc1s');
  });

  it('the LOD1, damaged and wreck models point at one copy of each texture', async () => {
    const out = await run('shared', CONFIG);
    const { index } = verifyDirectory(out);
    const a = texturesOf(index, 'models/tank_lod1.glb', out);
    expect(texturesOf(index, 'models/tank_damaged.glb', out)).toEqual(a);
    expect(texturesOf(index, 'models/tank_wreck.glb', out)).toEqual(a);
    const files = Object.keys(index.packs['u2050-test'] ?? {}).filter((p) => p.endsWith('.ktx2'));
    expect(files.length).toBe(3); // three textures for three models
  });

  it('the visual states name the LOD1 model, the LOD0 model is the optional close-up, and the masks are copied', async () => {
    const out = await run('closeup', CONFIG, { closeup: true });
    const { index } = verifyDirectory(out);
    const vs = JSON.parse(readFileSync(join(out, 'c', index.packs['u2050-test']?.['visual-states/u2050.Tank.json']?.hash as string), 'utf8')) as { parts: { states: { model: string }[] }[] };
    expect(vs.parts[0]?.states.map((s) => s.model)).toEqual(['models/tank_lod1.glb', 'models/tank_damaged.glb']);
    expect(index.packs['u2050-test']?.['visual-states/u2050.Tank.json']?.derived).toBe(true);
    expect(index.groups['unit:u2050.Tank']?.files).not.toContain('u2050-test:models/tank.glb');
    expect(index.groups['closeup:u2050.Tank']).toMatchObject({ kind: 'closeup', optional: true, lod: 'close' });
    expect(index.groups['closeup:u2050.Tank']?.files).toContain('u2050-test:models/tank.glb');
    expect(index.groups['unit:u2050.Tank']?.files).toContain('u2050-test:textures/tank_lod1_team.png');
    expect(index.groups['closeup:u2050.Tank']?.files).toContain('u2050-test:textures/tank_team.png');
    const closeTextures = texturesOf(index, 'models/tank.glb', out);
    expect(closeTextures.every((t) => codecOf(out, index, t) === 'uastc')).toBe(true); // the close-up default
  });

  it('the shipped model keeps the named nodes, the material name and the team-colour flags the engine reads', async () => {
    const out = await run('names', CONFIG);
    const { index } = verifyDirectory(out);
    const glb = parseGlb(new Uint8Array(readFileSync(join(out, 'c', index.packs['u2050-test']?.['models/tank_lod1.glb']?.hash as string))));
    const names = (glb.json.nodes ?? []).map((n) => n.name);
    expect(names).toContain('TURRET');
    expect(names).toContain('TANK');
    expect(glb.json.materials?.[0]?.name).toBe('TANK_mat');
    expect(glb.json.materials?.[0]?.extras?.gen?.teamMask).toBe('textures/tank_lod1_team.png');
    expect(glb.json.extensionsUsed).toContain('EXT_meshopt_compression');
    expect(glb.json.extensionsUsed).not.toContain('KHR_texture_transform'); // UVs stay floats: the team mask samples with the model's UVs
  });

  it('a second release of an unchanged source writes the same hashes (nothing to re-download)', async () => {
    const a = verifyDirectory(await run('rel-a', CONFIG)).index;
    const b = verifyDirectory(await run('rel-b', CONFIG)).index;
    expect(JSON.stringify(b.packs)).toBe(JSON.stringify(a.packs));
  });

  it('the plain layout writes ordinary pack directories the viewer opens', async () => {
    const out = await run('plain', CONFIG, { layout: 'plain' });
    expect(statSync(join(out, 'u2050-test/models/tank_lod1.glb')).size).toBeGreaterThan(100);
    expect(statSync(join(out, 'u2050-test/bindings.json')).size).toBeGreaterThan(10);
  });
});

void writeFileSync;

describe('texture size caps', () => {
  it('ships wreck models at 1024 and every other model at the release cap (ship.config.json)', () => {
    expect(maxSizeFor(CONFIG, 'models/flint_wreck.glb', 'game')).toBe(1024);
    expect(maxSizeFor(CONFIG, 'models/flint_wreck.glb', 'closeup')).toBe(1024);
    expect(maxSizeFor(CONFIG, 'models/flint_lod1.glb', 'game')).toBe(2048);
    expect(maxSizeFor(CONFIG, 'models/flint_damaged.glb', 'game')).toBe(2048);
    expect(maxSizeFor(CONFIG, 'models/flint.glb', 'closeup')).toBe(0);
  });
});

describe.skipIf(gltfpack === null)('a partial build over a base release (--only with --base)', () => {
  const ALPHA = { id: 'u2050.Alpha', seed: 1, label: 'Alpha' };
  const BRAVO = { id: 'u2050.Bravo', seed: 2, label: 'Bravo' };
  const CHARLIE = { id: 'u2050.Charlie', seed: 3, label: 'Charlie' };
  let root: string;
  let src: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'ship-only-base-'));
    src = join(root, 'src');
    writeSyntheticUnits(src, 'u2050-fleet', [ALPHA, BRAVO, CHARLIE]);
    writeSyntheticUnits(src, 'u2050-kiln', [{ id: 'u2050.Kiln', seed: 4, label: 'Kiln' }]);
  });
  afterAll(() => { rmSync(root, { recursive: true, force: true }); });

  const build = async (name: string, only?: string[], base?: string): Promise<string> => {
    const out = join(root, name);
    await buildRelease({
      src, out, version: '1', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed',
      ...(only !== undefined ? { only } : {}), ...(base !== undefined ? { base } : {}),
      packer: { gltfpack: gltfpack as string, gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads: 2 }, log: () => {},
    });
    return out;
  };
  const fileOf = (out: string, index: ContentIndexV0, pack: string, path: string): string =>
    readFileSync(join(out, 'c', index.packs[pack]?.[path]?.hash as string), 'utf8');

  it('leaves out the unit art nothing can show, the base\'s as well as its own', async () => {
    const base = await build('reach-base');
    const out = join(root, 'reach');
    const result = await buildRelease({
      src, out, version: '2', game: '2050', engine: '0.1', config: CONFIG, closeup: false, audio: null, jobs: 2, layout: 'hashed', only: ['u2050.Alpha'], base,
      reachable: new Set(['u2050.Alpha', 'u2050.Bravo']), packer: { gltfpack: gltfpack as string, gltfpackVersion: GLTFPACK_VERSION(), cacheDir: join(out, '.cache'), threads: 2 }, log: () => {},
    });
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);
    expect(Object.keys(index.units).sort()).toEqual(['u2050.Alpha', 'u2050.Bravo']);
    expect(result.report.dropped.map((d) => d.units)).toEqual([['u2050.Charlie'], ['u2050.Kiln']]);
    expect(readdirSync(join(out, 'c')).sort()).toEqual([...new Set(Object.values(index.packs).flatMap((p) => Object.values(p).map((f) => f.hash)))].sort());
  });

  it('re-shipping one unit keeps the base pack\'s other units, and a pack the build does not ship keeps its files', async () => {
    const base = await build('base');
    const baseIndex = verifyDirectory(base).index;
    // the source's Bravo changes: a new model and a new label
    writeSyntheticUnits(src, 'u2050-fleet', [ALPHA, { ...BRAVO, seed: 22, label: 'Bravo Mk II' }, CHARLIE]);
    const out = await build('partial', ['u2050.Bravo'], base);
    const { index, problems } = verifyDirectory(out);
    expect(problems).toEqual([]);

    const bindings = JSON.parse(fileOf(out, index, 'u2050-fleet', 'bindings.json')) as SkinBindingsV0;
    expect(Object.keys(bindings.bindings).sort()).toEqual(['u2050.Alpha', 'u2050.Bravo', 'u2050.Charlie']);
    expect(bindings.bindings['u2050.Alpha']).toEqual({ visualStates: 'visual-states/u2050.Alpha.json' });
    expect(bindings.bindings['u2050.Bravo']).toEqual({ visualStates: 'visual-states/u2050.Bravo.json' });

    const units = JSON.parse(fileOf(out, index, 'u2050-fleet', 'units.json')) as UnitsFileV0;
    expect(units.units.map((u) => u.id)).toEqual(['u2050.Alpha', 'u2050.Bravo', 'u2050.Charlie']);
    expect(units.units.map((u) => u.label)).toEqual(['Alpha', 'Bravo Mk II', 'Charlie']);

    // the re-shipped unit's files are the new build's; the base's other units keep the base's files
    expect(index.packs['u2050-fleet']?.['models/bravo.glb']?.hash).not.toBe(baseIndex.packs['u2050-fleet']?.['models/bravo.glb']?.hash);
    expect(index.packs['u2050-fleet']?.['models/alpha.glb']?.hash).toBe(baseIndex.packs['u2050-fleet']?.['models/alpha.glb']?.hash);
    expect(index.groups['unit:u2050.Bravo']?.kind).toBe('unit');

    // u2050-kiln ships none of the --only units: its files are the base's, byte for byte
    expect(index.packs['u2050-kiln']?.['bindings.json']?.hash).toBe(baseIndex.packs['u2050-kiln']?.['bindings.json']?.hash);
    expect(index.packs['u2050-kiln']?.['units.json']?.hash).toBe(baseIndex.packs['u2050-kiln']?.['units.json']?.hash);
    expect(Object.keys(index.units).sort()).toEqual(['u2050.Alpha', 'u2050.Bravo', 'u2050.Charlie', 'u2050.Kiln']);
  });
});
