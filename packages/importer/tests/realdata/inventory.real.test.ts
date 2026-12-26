// Criterion 4 (plan section 7): docs/plans/behaviour-inventory.{md,json} regenerate byte for byte from the code on the
// stock install, list all 205 used module types with a count and an engine component each, and MODULE_MAP has 223
// rows. Local only; reads the install READ ONLY and writes only to a temp directory.
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { runInventory } from '../../src/cli';
import { MODULE_MAP } from '../../src/rules/moduleMap';
import { ZH, defineRealGuard, describeReal } from './env';

defineRealGuard();

const committed = (name: string): URL => new URL(`../../../../docs/plans/${name}`, import.meta.url);

describeReal('real data: the committed behaviour inventory', () => {
  let out: string;
  let code: number;

  beforeAll(async () => {
    out = await mkdtemp(join(tmpdir(), 'gen-inventory-'));
    code = await runInventory({ data: ZH!, base: null, out, profile: 'stock', archives: null, language: null, quiet: true }, () => {});
  }, 300_000);
  afterAll(async () => {
    if (out) await rm(out, { recursive: true, force: true });
  });

  it('GEN-C-INV-1: regeneration exits 0 and equals the committed markdown and JSON byte for byte', async () => {
    expect(code).toBe(0);
    for (const name of ['behaviour-inventory.md', 'behaviour-inventory.json']) {
      const fresh = await readFile(join(out, name));
      const kept = await readFile(committed(name));
      expect(fresh.length, name).toBeGreaterThan(10_000);
      expect(fresh.equals(kept), `${name} differs from ${fileURLToPath(committed(name))}; run \`npm run inventory\` and review the diff`).toBe(true);
    }
  });

  it('GEN-C-INV-2: 223 MODULE_MAP rows; the inventory lists all 205 used types, each with declaration count and engine component, 18 unused', async () => {
    expect(MODULE_MAP).toHaveLength(223);
    const inv = JSON.parse(await readFile(committed('behaviour-inventory.json'), 'utf8')) as {
      rows: { zh: string; declarations: number; row: { type: string } | null }[];
      unusedTypes: string[]; missingRows: string[]; fieldKeys: { domain: string }[];
    };
    expect(inv.rows).toHaveLength(205);
    expect(inv.missingRows).toEqual([]);
    expect(inv.unusedTypes).toHaveLength(18);
    expect(inv.rows.every((r) => r.declarations > 0 && r.row !== null && r.row.type.length > 0)).toBe(true);
    expect(inv.fieldKeys.filter((k) => k.domain === 'unknown')).toEqual([]);
    const md = await readFile(committed('behaviour-inventory.md'), 'utf8');
    for (const r of inv.rows) expect(md.includes(`| ${r.zh} | ${r.declarations} |`), r.zh).toBe(true);
    const used = md.slice(md.indexOf('## Module types used (205)'), md.indexOf('## Families and effort'));
    expect(used.split('\n').filter((l) => /^\| (behavior|body|draw|clientUpdate) \|/.test(l))).toHaveLength(205);
  });
});
