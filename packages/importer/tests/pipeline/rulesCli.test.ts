// `threat-command import --only rules` and `threat-command migrate-rules` through the CLI entry points, on disk (plan 9.2 items 6 and 8).
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative as nodeRelative, sep } from 'node:path';
import { stableJson } from '@threat-command/packs';
import type { RulesFileV0 } from '@threat-command/packs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UsageError, main, parseImportArgs, parseMigrateArgs, runMigrate } from '../../src/cli';
import { buildRuleset } from '../../src/rules/buildRuleset';
import { moduleRow } from '../../src/rules/moduleMap';
import { loadRulesSource } from '../../src/rules/source/loadRulesSource';
import { DEFAULT_OBJECT, iniVfs } from '../rules/source/helpers';
import type { MemoryTree } from '../helpers/memoryDirectory';
import { installTree } from './syntheticInstall';
/** Repo-relative path with `/` separators on every OS. */
const relative = (from: string, to: string): string => nodeRelative(from, to).split(sep).join('/');

let root: string;
let zh: string;

function writeTree(dir: string, tree: MemoryTree): void {
  mkdirSync(dir, { recursive: true });
  for (const [name, v] of Object.entries(tree)) {
    if (typeof v === 'string' || v instanceof Uint8Array) writeFileSync(join(dir, name), v);
    else writeTree(join(dir, name), v);
  }
}

function listAll(dir: string, base = dir): string[] {
  const out: string[] = [];
  for (const n of readdirSync(dir).sort()) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...listAll(p, base));
    else out.push(relative(base, p));
  }
  return out;
}

const sha = (path: string): string => createHash('sha256').update(readFileSync(path)).digest('hex');

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'gen-rules-cli-'));
  zh = join(root, 'Zero Hour');
  writeTree(zh, installTree());
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('threat-command import --only rules', () => {
  it('parses the option and rejects other values', () => {
    expect(parseImportArgs(['--data', 'a', '--out', 'b', '--only', 'rules']).only).toBe('rules');
    expect(() => parseImportArgs(['--data', 'a', '--out', 'b', '--only', 'models'])).toThrow('--only must be rules');
  });

  it('writes the ruleset files and nothing else, identical to the same files of a full import', async () => {
    const full = join(root, 'full');
    const only = join(root, 'only');
    expect(await main(['import', '--data', zh, '--out', full, '--profile', 'stock', '--quiet'])).toBe(0);
    expect(await main(['import', '--data', zh, '--out', only, '--profile', 'stock', '--only', 'rules', '--quiet'])).toBe(0);
    const files = listAll(only);
    expect(files).toEqual([
      'rules-report.json', 'zh-rules/pack.json', 'zh-rules/provenance.json',
      ...['armors', 'commandSets', 'commands', 'crates', 'factions', 'gameData', 'locomotors', 'objectCreationLists', 'objects', 'sciences', 'skirmishAi', 'specialPowers', 'upgrades', 'weapons'].map((k) => `zh-rules/rules/${k}.json`),
      'zh-skin/strings/en.json', 'zh-skin/ui/cameos.json', 'zh-skin/ui/images.json', 'zh-skin/unmapped.json',
    ]);
    expect(files).toHaveLength(21);
    for (const f of files) expect(sha(join(only, f)), f).toBe(sha(join(full, f)));
    expect(listAll(full).length).toBeGreaterThan(30);
  });
});

describe('threat-command migrate-rules', () => {
  const WORLD: Readonly<Record<string, string>> = {
    'default/object.ini': DEFAULT_OBJECT,
    'object/units.ini': 'Object Tank\n  KindOf = VEHICLE\n  Body = ActiveBody B1\n    MaxHealth = 480\n  End\n  Behavior = LifetimeUpdate L1\n    MinLifetime = 10\n    MaxLifetime = 20\n  End\nEnd\n',
    'weapon.ini': 'Weapon Gun\n  AttackRange = 100\n  ShotsPerBarrel = 2\nEnd\n',
    'locomotor.ini': 'Locomotor L\n  Speed = 30\n  StickToGround = Yes\nEnd\n',
  };

  async function writeV0(dir: string): Promise<Map<string, RulesFileV0>> {
    const src = await loadRulesSource(iniVfs(WORLD), moduleRow);
    const v0 = buildRuleset(src, { text: null, modules: moduleRow, generator: { name: 'gen-importer', version: '0' }, schema: 0 });
    mkdirSync(join(dir, 'zh-rules', 'rules'), { recursive: true });
    mkdirSync(join(dir, 'zh-skin'), { recursive: true });
    for (const [kind, file] of v0.files) writeFileSync(join(dir, 'zh-rules', 'rules', `${kind}.json`), stableJson(file));
    writeFileSync(join(dir, 'zh-rules', 'provenance.json'), stableJson(v0.provenance));
    writeFileSync(join(dir, 'zh-skin', 'unmapped.json'), stableJson(v0.skinUnmapped));
    const v1 = buildRuleset(src, { text: null, modules: moduleRow, generator: { name: 'gen-importer', version: '0' }, schema: 1 });
    return v1.files as Map<string, RulesFileV0>;
  }

  it('parses its options', () => {
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b'])).toEqual({ in: 'a', out: 'b', data: null, base: null, profile: 'stock', language: null, to: 1 });
    expect(() => parseMigrateArgs(['--out', 'b'])).toThrow('--in is required');
    expect(() => parseMigrateArgs(['--in', 'a', '--out', 'b', '--only', 'rules'])).toThrow(UsageError);
  });

  it('accepts --to 3 (Milestone 6) and --to 4 (Milestone 6b); --to 5 is gen.rules/5, --to 6 is gen.rules/6, --to 7 is not a schema; --to 3 on a directory that holds no gen.rules/2 pack fails plainly', async () => {
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '3'])).toMatchObject({ to: 3 });
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '4'])).toMatchObject({ to: 4 });
    expect(parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '5'])).toMatchObject({ to: 5 });
    expect(() => parseMigrateArgs(['--in', 'a', '--out', 'b', '--to', '7'])).toThrow('--to must be 1, 2, 3, 4, 5 or 6');
    await expect(runMigrate({ in: join(root, 'a'), out: join(root, 'b'), data: null, base: null, profile: 'stock', language: null, to: 3 })).rejects.toThrow(/ENOENT/);
  });

  it('converts a v0 pack on disk to the fresh v1 files, with an empty gameData when no install is given', async () => {
    const inDir = join(root, 'v0');
    const outDir = join(root, 'v1');
    const fresh = await writeV0(inDir);
    const log: string[] = [];
    expect(await runMigrate({ in: inDir, out: outDir, data: null, base: null, profile: 'stock', language: null }, (l) => log.push(l))).toBe(0);
    expect(log.join('\n')).toMatch(/no --data given/);
    for (const [kind, file] of fresh) {
      if (kind === 'gameData') continue;
      expect(readFileSync(join(outDir, 'zh-rules', 'rules', `${kind}.json`), 'utf8'), kind).toBe(stableJson(file));
    }
    expect(JSON.parse(readFileSync(join(outDir, 'zh-rules', 'rules', 'gameData.json'), 'utf8'))).toEqual({ schema: 'gen.rules/1', kind: 'gameData', entries: [] });
    expect(readFileSync(join(outDir, 'zh-skin', 'unmapped.json'), 'utf8')).toBe(readFileSync(join(inDir, 'zh-skin', 'unmapped.json'), 'utf8'));
  });

  it('refuses a pack that is not gen.rules/0, and an output equal to the input', async () => {
    const inDir = join(root, 'v0b');
    await writeV0(inDir);
    await expect(runMigrate({ in: inDir, out: inDir, data: null, base: null, profile: 'stock', language: null }, () => undefined)).rejects.toThrow(UsageError);
    const bad = JSON.parse(readFileSync(join(inDir, 'zh-rules', 'rules', 'weapons.json'), 'utf8')) as RulesFileV0;
    writeFileSync(join(inDir, 'zh-rules', 'rules', 'weapons.json'), stableJson({ ...bad, schema: 'gen.rules/1' }));
    await expect(runMigrate({ in: inDir, out: join(root, 'v1b'), data: null, base: null, profile: 'stock', language: null }, () => undefined)).rejects.toThrow('not gen.rules/0');
  });
});
