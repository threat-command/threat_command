// The core-map gate (docs/plans/maps-2050.md 6.3; docs/plans/tc-visual/MAP01_BUILD_PLAN.md S0): every committed core map compiles, matches its goldens in content/maps/core/index.json,
// has no analyser error with its own palette's ruleset, and holds the pocket bars of its row. A compiler or source change that moves a hash is re-recorded deliberately
// with `npm run maps:build -- --record`; this test never rewrites a golden.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { pocketBarFailures } from '../src';
import { CORE_DIR, CORE_INDEX, checkCoreMap, coreSlugs, readCoreIndex } from '../cli/coreMaps';

describe('core maps: the index', () => {
  it('index.json exists and lists exactly the folders under content/maps/core that hold a map', () => {
    expect(existsSync(CORE_INDEX)).toBe(true);
    const index = readCoreIndex();
    expect(index.schema).toBe('gen.core-index/0');
    const slugs = coreSlugs();
    expect(slugs.length).toBeGreaterThan(0);
    expect(Object.keys(index.maps).sort()).toEqual(slugs);
  });

  it('every folder has the whole source: map.json and the three rasters', () => {
    for (const slug of coreSlugs()) for (const f of ['map.json', 'height.png', 'paint.png', 'passability.png']) expect(existsSync(join(CORE_DIR, slug, f)), `${slug}/${f}`).toBe(true);
  });
});

describe('core maps: each map', () => {
  const index = readCoreIndex();
  const slugs = coreSlugs();

  it.each(slugs)('%s compiles to its recorded hashes and has no analyser error', async (slug) => {
    const row = index.maps[slug];
    expect(row, `${slug} has no row in index.json`).toBeDefined();
    const { compiled, report } = await checkCoreMap(slug, row);
    expect(compiled.logicHash, 'logicHash differs from index.json: re-record with `npm run maps:build -- --record` if the change is meant').toBe(row?.logicHash);
    expect(compiled.sourceHash, 'sourceHash differs from index.json').toBe(row?.sourceHash);
    expect(report.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    // the ruleset checks ran: an unknown palette would skip them silently
    expect(report.skipped.filter((k) => k === 'content' || k === 'base-area')).toEqual([]);
    expect(report.warnings.map((w) => w.code).sort(), 'the map\'s warnings may not grow').toEqual([...(row?.warnings ?? [])].sort());
  }, 300_000);

  it('the pocket gate fails a map that cannot meet it: First Light is open ground with no ridge ring', async () => {
    const row = { ...index.maps['s1-first-light']!, pocket: { farRadius: 600, bars: { mouths: [2, 3], mouthWidth: [80, 200], mouthWidthWithObjects: 60, front: 450, spread: 120 } } } as typeof index.maps[string];
    const { report } = await checkCoreMap('s1-first-light', row);
    const failures = report.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row!.pocket!.bars, `start ${i + 1}`));
    expect(failures.length).toBeGreaterThan(0);
    expect(failures.join('\n')).toMatch(/front is \d+, at most 450/);
  }, 300_000);

  it.each(slugs.filter((s) => index.maps[s]?.pocket !== undefined))('%s holds its pocket bars', async (slug) => {
    const row = index.maps[slug]!;
    const { report } = await checkCoreMap(slug, row);
    const failures = report.perStart.flatMap((p, i) => pocketBarFailures(p.pocket, row.pocket!.bars, `start ${i + 1}`));
    expect(failures).toEqual([]);
  }, 300_000);
});
