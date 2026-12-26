// The CLI skips a real-data scenario that needs a newer ruleset schema than the pack carries (WP-B added it with the zh/m5-b files,
// which need gen.rules/2 and run only once the importer writes it); GEN_REAL_REQUIRED=1 turns the skip into a failure.
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = fileURLToPath(new URL('../../../..', import.meta.url));
const CLI = join(ROOT, 'packages/sim/cli/scenario.ts');

function packWith(schema: string): string {
  const packs = mkdtempSync(join(tmpdir(), 'gen-schema-'));
  const rules = join(packs, 'zh-rules', 'rules');
  mkdirSync(rules, { recursive: true });
  writeFileSync(join(rules, 'objects.json'), JSON.stringify({ schema, kind: 'objects', entries: [] }));
  return packs;
}

const scenario = (dir: string, schema: string): string => {
  const file = join(dir, `s-${schema.replace(/\W/g, '')}.json`);
  writeFileSync(file, JSON.stringify({
    schema: 'gen.scenario/1', id: 'test.needs-schema', description: 'x', ruleset: { pack: 'zh-rules', schema }, seed: 1,
    map: { synthetic: { kind: 'flat', cells: [10, 10], height: 0 } },
    players: [{ id: 'a', faction: 'f' }], objects: [], commands: [], run: { maxTicks: 3 }, expect: [{ check: 'endTick', min: 3, max: 3 }],
  }));
  return file;
};

const cli = (args: string[], env: Record<string, string>) => {
  const r = spawnSync(process.execPath, ['--import', 'tsx', CLI, ...args], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, GEN_REAL_REQUIRED: '', ...env } });
  return { code: r.status, out: r.stdout };
};

describe('ruleset schema gate', () => {
  it('a ^2 scenario on a gen.rules/1 pack is skipped with the reason, and a ^1 scenario runs', () => {
    const packs = packWith('gen.rules/1');
    const dir = mkdtempSync(join(tmpdir(), 'gen-schema-s-'));
    const r2 = cli([scenario(dir, '^2'), '--packs', packs], {});
    expect(r2.code).toBe(0);
    expect(r2.out).toContain('SKIP  test.needs-schema');
    expect(r2.out).toContain('needs ruleset schema ^2, pack "zh-rules" is gen.rules/1');
    const r1 = cli([scenario(dir, '^1'), '--packs', packs], {});
    expect(r1.out).toContain('PASS  test.needs-schema');
  });

  it('GEN_REAL_REQUIRED=1 makes the skip a failure', () => {
    const packs = packWith('gen.rules/1');
    const dir = mkdtempSync(join(tmpdir(), 'gen-schema-s-'));
    const r = cli([scenario(dir, '^2'), '--packs', packs], { GEN_REAL_REQUIRED: '1' });
    expect(r.code).toBe(1);
    expect(r.out).toContain('FAIL  test.needs-schema');
  });

  it('a gen.rules/2 pack runs a ^2 scenario', () => {
    const packs = packWith('gen.rules/2');
    const dir = mkdtempSync(join(tmpdir(), 'gen-schema-s-'));
    const r = cli([scenario(dir, '^2'), '--packs', packs], {});
    expect(r.out).toContain('PASS  test.needs-schema');
  });
});
