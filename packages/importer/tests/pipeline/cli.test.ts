import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Vfs } from '@threat-command/formats';
import { UsageError, assertOutputOutsideData, dataFingerprint, importExitCode, main, parseImportArgs, parseInventoryArgs, runImport, runInventory } from '../../src/cli';
import type { RulesSource } from '../../src/rules/contracts';
import { syntheticSource } from '../rules/inventoryFixture';
import type { MemoryTree } from '../helpers/memoryDirectory';
import { SHADER_OPAQUE, hlodChunk, meshChunk, w3dFile } from '@threat-command/formats/testing';
import { big } from '../helpers/memoryDirectory';
import { installTree } from './syntheticInstall';

let root: string;
let zh: string;

function writeTree(dir: string, tree: MemoryTree): void {
  mkdirSync(dir, { recursive: true });
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || v instanceof Uint8Array) writeFileSync(join(dir, name), v);
    else writeTree(join(dir, name), v);
  }
}

/** `relative(base, p)` with `/` separators on every OS (Windows gives `a\\b`), so the tests can match on one spelling. */
function relPosix(base: string, p: string, api: Pick<typeof path, 'relative' | 'sep'> = path): string {
  return api.relative(base, p).split(api.sep).join('/');
}

function listAll(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...listAll(p, base));
    else out.push(relPosix(base, p));
  }
  return out;
}

function diskTreeHash(dir: string): string {
  const h = createHash('sha256');
  for (const p of listAll(dir)) h.update(`${p}\0${createHash('sha256').update(readFileSync(join(dir, p))).digest('hex')}\n`);
  return h.digest('hex');
}

const quiet = (): void => undefined;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'gen-cli-test-'));
  zh = join(root, 'Zero Hour');
  writeTree(zh, installTree());
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('parseImportArgs', () => {
  it('reads every option and applies defaults', () => {
    expect(parseImportArgs(['--data', 'a', '--out', 'b'])).toEqual({ data: 'a', base: null, out: 'b', profile: 'stock', archives: null, language: null, maps: "official", quiet: false, only: null });
    expect(parseImportArgs(['--data', 'a', '--base', 'c', '--out', 'b', '--profile', 'installed', '--archives', 'x.big, base:W3D.big', '--language', 'German', '--maps', 'none', '--quiet'])).toEqual({
      data: 'a', base: 'c', out: 'b', profile: 'installed', archives: ['x.big', 'base:W3D.big'], language: 'German', maps: 'none', quiet: true, only: null,
    });
  });
  it('--maps takes official, all or none', () => {
    expect(parseImportArgs(['--data', 'a', '--out', 'b', '--maps', 'all']).maps).toBe('all');
    expect(parseImportArgs(['--data', 'a', '--out', 'b', '--maps', 'none']).maps).toBe('none');
    expect(() => parseImportArgs(['--data', 'a', '--out', 'b', '--maps', 'some'])).toThrow('--maps must be official, all or none');
  });
  it('rejects missing, unknown and malformed options', () => {
    expect(() => parseImportArgs(['--out', 'b'])).toThrow('--data is required');
    expect(() => parseImportArgs(['--data', 'a'])).toThrow('--out is required');
    expect(() => parseImportArgs(['--data', 'a', '--out', 'b', '--profile', 'mod'])).toThrow('--profile must be stock or installed');
    expect(() => parseImportArgs(['--data', 'a', '--out'])).toThrow('--out needs a value');
    expect(() => parseImportArgs(['--data', 'a', '--out', 'b', '--bogus'])).toThrow('unknown option --bogus');
  });
});

describe('output-directory guard', () => {
  it('GEN-A-P2-6: --out equal to, inside, or reached through a link into the data directory is refused', async () => {
    await expect(assertOutputOutsideData(zh, [zh])).rejects.toThrow(UsageError);
    await expect(assertOutputOutsideData(join(zh, 'packs'), [zh])).rejects.toThrow('must not be inside');
    await expect(assertOutputOutsideData(join(zh, 'a', 'b', 'c'), [zh])).rejects.toThrow('must not be inside'); // does not exist yet
    await expect(assertOutputOutsideData(join(zh, 'ZH_Generals', 'out'), [zh])).rejects.toThrow('must not be inside');
    const link = join(root, 'link-to-zh');
    symlinkSync(zh, link);
    await expect(assertOutputOutsideData(join(link, 'packs'), [zh])).rejects.toThrow('must not be inside');
    await expect(assertOutputOutsideData(join(root, 'out'), [join(root, 'elsewhere'), zh])).resolves.toBeUndefined();
    // a sibling whose name merely starts with the data dir's name is not inside it
    await expect(assertOutputOutsideData(`${zh}-packs`, [zh])).resolves.toBeUndefined();
  });

  it('the CLI exits 2 and creates nothing in the data directory', async () => {
    const before = listAll(zh);
    const code = await main(['import', '--data', zh, '--out', join(zh, 'packs'), '--quiet']);
    expect(code).toBe(2);
    expect(listAll(zh)).toEqual(before);
  });

  it('--base is guarded too', async () => {
    const base = join(zh, 'ZH_Generals');
    const code = await main(['import', '--data', zh, '--base', base, '--out', join(base, 'x'), '--quiet']);
    expect(code).toBe(2);
  });
});

describe('listAll path spelling (Windows pass: it returned backslash paths there)', () => {
  it('relPosix turns Windows separators into slashes', () => {
    expect(relPosix('C:\\out', 'C:\\out\\zh-rules\\rules\\units.json', path.win32)).toBe('zh-rules/rules/units.json');
    expect(relPosix('/out', '/out/zh-rules/rules/units.json', path.posix)).toBe('zh-rules/rules/units.json');
  });
});

describe('threat-command import end to end (on-disk synthetic install)', () => {
  it('exits 0, writes the packs, and two runs give identical bytes on disk', async () => {
    const dataBefore = listAll(zh);
    const out1 = join(root, 'out1');
    const out2 = join(root, 'out2');
    expect(await runImport({ data: zh, base: null, out: out1, profile: 'stock', archives: null, language: null, maps: "none" as const, quiet: true, only: null }, quiet)).toBe(0);
    expect(await main(['import', '--data', zh, '--out', out2, '--profile', 'stock', '--maps', 'none', '--quiet'])).toBe(0);
    // 18 M1 files + 14 rules/*.json (the twelve kinds of gen.rules/1, `crates` and `skirmishAi`) + provenance.json + zh-skin/unmapped.json + rules-report.json + the skin UI documents (ui/images, ui/cameos, strings/en)
    expect(listAll(out1)).toHaveLength(48); // 38 + the ten skin documents of the look pass (Look phase 0)
    expect(listAll(out1).filter((f) => /zh-rules\/rules\/[a-zA-Z]+\.json$/.test(f))).toHaveLength(14);
    expect(listAll(out1)).toEqual(expect.arrayContaining(['rules-report.json']));
    expect(listAll(out2)).toEqual(listAll(out1));
    expect(diskTreeHash(out2)).toBe(diskTreeHash(out1));
    const report = JSON.parse(readFileSync(join(out1, 'import-report.json'), 'utf8')) as { totals: { modelFailed: number; modelFiles: number } };
    expect([report.totals.modelFiles, report.totals.modelFailed]).toEqual([4, 0]);
    expect(listAll(zh)).toEqual(dataBefore); // the install was only read
  });

  it('exits 1 when a model-bearing file fails to convert', async () => {
    const broken = join(root, 'broken');
    const tree = installTree();
    // A model whose skeleton is not in the game data cannot be converted (missing-hierarchy).
    const mesh = meshChunk({
      name: 'BODYMESH', container: 'BROKEN', positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], normals: [0, 0, 1, 0, 0, 1, 0, 0, 1], triangles: [0, 1, 2], triangleNormals: [0, 0, 1],
      shaders: [SHADER_OPAQUE], vertexMaterials: [{ name: 'vm0' }], textures: [{ name: 'ZHTEX.TGA' }],
      passes: [{ vertexMaterialIds: [0], shaderIds: [0], stages: [{ textureIds: [0], texcoords: [0, 0, 1, 0, 0, 1] }] }],
    });
    const hlod = hlodChunk({ name: 'BROKEN', hierarchyName: 'GONE_SKL', lods: [{ subObjects: [{ boneIndex: 1, name: 'BROKEN.BODYMESH' }] }] });
    tree['W3DZH.big'] = big({ 'Art\\W3D\\UvTank.W3D': w3dFile(mesh, hlod) });
    writeTree(broken, tree);
    const log: string[] = [];
    const code = await runImport({ data: broken, base: null, out: join(root, 'out-broken'), profile: 'stock', archives: null, language: null, maps: "none" as const, quiet: true, only: null }, (l) => log.push(l));
    expect(code).toBe(1);
    expect(log.join('\n')).toMatch(/modelFailed: [1-9]/);
  });

  it('exits 2 for a missing data directory', async () => {
    expect(await main(['import', '--data', join(root, 'nope'), '--out', join(root, 'o3'), '--quiet'])).toBe(2);
    expect(await main(['bogus'])).toBe(2);
  });
});

// ── threat-command inventory ────────────────────────────────────────────────────────────────

/** The inventory fixture without its `X` module, whose type has no MODULE_MAP row: every remaining type is a real EA name. */
function fullyMappedSource(): RulesSource {
  const s = syntheticSource();
  return { ...s, entries: s.entries.map((e) => ({ ...e, modules: e.modules.filter((m) => m.zh !== 'X') })) };
}
const inject = (source: RulesSource) => ({ loadRulesSource: async () => source });
const invArgs = (out: string) => ({ data: zh, base: null, out, profile: 'stock' as const, archives: null, language: null, maps: "none" as const, quiet: true, only: null });

describe('parseInventoryArgs', () => {
  it('takes the same options as import', () => {
    expect(parseInventoryArgs(['--data', 'a', '--out', 'b'])).toEqual({ data: 'a', base: null, out: 'b', profile: 'stock', archives: null, language: null, maps: "official", quiet: false, only: null });
    expect(parseInventoryArgs(['--data', 'a', '--base', 'c', '--out', 'b', '--profile', 'installed', '--archives', 'x.big', '--language', 'German', '--maps', 'none', '--quiet'])).toEqual({
      data: 'a', base: 'c', out: 'b', profile: 'installed', archives: ['x.big'], language: 'German', maps: 'none', quiet: true, only: null,
    });
    expect(() => parseInventoryArgs(['--out', 'b'])).toThrow('--data is required');
    expect(() => parseInventoryArgs(['--data', 'a'])).toThrow('--out is required');
    expect(() => parseInventoryArgs(['--data', 'a', '--out', 'b', '--profile', 'mod'])).toThrow('--profile must be stock or installed');
  });
});

describe('threat-command inventory', () => {
  it('GEN-C-P1-6: exits 2 for usage and I/O errors and writes nothing', async () => {
    const before = listAll(zh);
    expect(await main(['inventory'])).toBe(2);
    expect(await main(['inventory', '--data', zh])).toBe(2);
    expect(await main(['inventory', '--data', join(root, 'nope'), '--out', join(root, 'inv-nope')])).toBe(2);
    expect(await main(['inventory', '--data', zh, '--out', join(zh, 'inv')])).toBe(2); // out inside the install
    expect(await main(['inventory', '--data', zh, '--out', join(root, 'inv-x'), '--bogus'])).toBe(2);
    expect(listAll(zh)).toEqual(before);
  });

  it('GEN-C-P1-7: exits 0 and writes the markdown and JSON when every module type has a row', async () => {
    const out = join(root, 'inv-ok');
    const log: string[] = [];
    expect(await runInventory({ ...invArgs(out) }, (l) => log.push(l), inject(fullyMappedSource()))).toBe(0);
    expect(listAll(out)).toEqual(['behaviour-inventory.json', 'behaviour-inventory.md']);
    const json = JSON.parse(readFileSync(join(out, 'behaviour-inventory.json'), 'utf8')) as { missingRows: string[]; rows: { zh: string }[]; fingerprint: string };
    expect(json.missingRows).toEqual([]);
    expect(json.fingerprint).toMatch(/^[0-9a-f]{16}$/);
    expect(json.fingerprint).not.toBe('e3b0c44298fc1c14'); // SHA-256 of no input: the install's INI files were hashed
    expect(json.rows.map((r) => r.zh)).toEqual(['W3DModelDraw', 'ActiveBody', 'DestroyDie']);
    const md = readFileSync(join(out, 'behaviour-inventory.md'), 'utf8');
    expect(md).toContain('| draw | W3DModelDraw | 3 | 3 | 3 | 3 | 2 | renderer.model |');
    expect(md).toContain(`Data fingerprint: ${json.fingerprint}`);
    expect(md).not.toContain(root); // no local paths in the document
    expect(log.join('\n')).not.toContain('no MODULE_MAP row');
  });

  it('GEN-C-P1-8: exits 1 and names every module type that has no MODULE_MAP row, still writing the files', async () => {
    const out = join(root, 'inv-missing');
    const log: string[] = [];
    expect(await runInventory({ ...invArgs(out) }, (l) => log.push(l), inject(syntheticSource()))).toBe(1);
    expect(log.join('\n')).toMatch(/1 module types have no MODULE_MAP row:\n {2}X$/);
    const json = JSON.parse(readFileSync(join(out, 'behaviour-inventory.json'), 'utf8')) as { missingRows: string[] };
    expect(json.missingRows).toEqual(['X']);
    expect(readFileSync(join(out, 'behaviour-inventory.md'), 'utf8')).toContain('## Module types without a MODULE_MAP row (1)');
  });

  it('two runs over the same install give identical files', async () => {
    const a = join(root, 'inv-a');
    const b = join(root, 'inv-b');
    await runInventory(invArgs(a), quiet, inject(fullyMappedSource()));
    await runInventory(invArgs(b), quiet, inject(fullyMappedSource()));
    expect(diskTreeHash(b)).toBe(diskTreeHash(a));
  });

  it('the data fingerprint covers the loaded rules INI bytes, in load order, and changes with any byte', async () => {
    const files: Record<string, string> = { 'data/ini/weapon.ini': 'Weapon A\nEnd\n', 'data/ini/weapon.txt': 'ignored', 'data/ini/object/c.ini': 'Object C\nEnd\n', 'data/ini/object/b.ini': 'Object B\nEnd\n' };
    const vfs = (f: Record<string, string>): Vfs =>
      ({
        get: (k: string) => (k in f ? { key: k } : undefined),
        list: (prefix: string) => Object.keys(f).filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key, path: key })),
        read: async (p: string) => new TextEncoder().encode(f[p]),
      }) as unknown as Vfs;
    const base = await dataFingerprint(vfs(files));
    expect(base).toMatch(/^[0-9a-f]{16}$/);
    expect(await dataFingerprint(vfs({ ...files }))).toBe(base);
    expect(await dataFingerprint(vfs({ ...files, 'data/ini/weapon.txt': 'changed' }))).toBe(base);
    expect(await dataFingerprint(vfs({ ...files, 'data/ini/object/c.ini': 'Object C\nEnd\n;' }))).not.toBe(base);
    expect(await dataFingerprint(vfs({ 'data/ini/weapon.ini': files['data/ini/weapon.ini'] as string }))).not.toBe(base);
  });
});

describe('threat-command import exit code', () => {
  it('GEN-C-P1-9: 1 when a model failed or the rules gate failed, 0 only when neither did', () => {
    expect(importExitCode(0, false)).toBe(0);
    expect(importExitCode(0, true)).toBe(1);
    expect(importExitCode(3, false)).toBe(1);
    expect(importExitCode(3, true)).toBe(1);
    expect(importExitCode(undefined, false)).toBe(1); // no count at all is not a pass
  });
});
