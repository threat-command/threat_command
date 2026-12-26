// The WP-B measurement (plan 3.4 and 8): `applyOverlays` over the real Zero Hour ruleset with a 300-patch mod, and the whole per-commit step the page runs
// (`effectiveOf`: apply + the column context). Reads the converted pack the importer wrote (GEN_PACKS, default /private/tmp/gen-packs-m6b-int); skipped when it is
// absent, a failure under GEN_REAL_REQUIRED=1. Nothing is written and no EA data is committed. The time is recorded in docs/decisions.md (MOD-D5).
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { applyOverlays } from '@threat-command/packs';
import type { OverlayV1, RulesDocs } from '@threat-command/packs';
import { MOD_COLUMNS, bulkApply, cellOf, editCell, effectiveOf, workspaceOf } from '../../src/mods';
import { realPacks } from '../../../../tests/realData';

const real = realPacks({ label: 'mods applyPerf on the real ruleset', need: ['zh-rules/rules/objects.json'] });
const PACKS = real.dir;
const have = real.have;
const KINDS = ['objects', 'weapons', 'armors', 'locomotors', 'gameData', 'upgrades', 'sciences', 'commandSets', 'commands', 'crates', 'objectCreationLists', 'factions', 'skirmishAi'];

describe.skipIf(!have && process.env.GEN_REAL_REQUIRED !== '1')('mods.applyPerf: a 300-patch mod on the real ruleset', () => {
  it('the converted pack is there (fails under GEN_REAL_REQUIRED=1 when it is not)', () => {
    expect(have).toBe(true);
  });
  if (!have) return;

  const stock: RulesDocs = Object.fromEntries(KINDS.flatMap((k) => {
    const f = join(PACKS, 'zh-rules/rules', `${k}.json`);
    return existsSync(f) ? [[k, JSON.parse(readFileSync(f, 'utf8')) as { schema: string; entries: unknown[] }] as const] : [];
  }));
  const ws = workspaceOf(stock);
  const schema = `^${stock.objects!.schema.split('/')[1]}`;
  const blank: OverlayV1 = { schema: 'gen.overlay/1', id: 'perf', label: 'Perf', targets: { pack: 'zh-rules', schema }, patches: [] };

  /** A mod of exactly 300 patches built through the page's own bulk edit: costs and vision relative, damage per unit (clones), until 300. */
  function mod300(): OverlayV1 {
    const withWeapon = [...ws.baseCtx.objects.keys()].filter((id) => cellOf(ws.baseCtx, id, MOD_COLUMNS.find((c) => c.id === 'damage')!) !== null);
    let o = blank;
    const ids = [...ws.baseCtx.objects.keys()];
    const r1 = bulkApply(ws, o, ids.slice(0, 100), [{ column: 'cost', op: 'mul', value: 1.1 }]);
    if (!r1.ok) throw new Error(r1.message);
    o = r1.overlay;
    const r2 = bulkApply(ws, o, ids.slice(0, 100), [{ column: 'vision', op: 'add', value: 10 }]);
    if (!r2.ok) throw new Error(r2.message);
    o = r2.overlay;
    for (const id of withWeapon) {
      if (o.patches.length >= 300) break;
      const r = editCell(ws, o, id, 'damage', 77); // "this unit only": a clone, a reference set and the field
      if (r.ok) o = r.overlay;
    }
    return { ...o, patches: o.patches.slice(0, 300) };
  }

  it('applyOverlays with 300 patches, and the whole commit step, in milliseconds', () => {
    const overlay = mod300();
    expect(stock.objects?.entries.length).toBeGreaterThan(2000);
    // dropping the tail of a clone group could dangle a reference: the slice is on a patch boundary only if it applies, so check it does
    const first = applyOverlays(stock, [overlay]);
    expect(first.ok, first.ok ? '' : JSON.stringify(first.errors.slice(0, 2))).toBe(true);
    expect(overlay.patches).toHaveLength(300);
    const time = (f: () => unknown): number => {
      const runs: number[] = [];
      for (let i = 0; i < 9; i++) { const t0 = performance.now(); f(); runs.push(performance.now() - t0); }
      return runs.sort((a, b) => a - b)[4] as number; // median
    };
    const applyMs = time(() => applyOverlays(stock, [overlay]));
    const commitMs = time(() => effectiveOf(ws, overlay));
    // eslint-disable-next-line no-console
    console.log(`mods.applyPerf: ${overlay.patches.length} patches on ${stock.objects?.entries.length} objects: applyOverlays ${applyMs.toFixed(1)} ms, effectiveOf (apply + column context) ${commitMs.toFixed(1)} ms (median of 9)`);
    expect(applyMs).toBeLessThan(50);
  });
});
