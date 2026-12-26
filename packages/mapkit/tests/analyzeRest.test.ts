// The rest of the analyser (docs/plans/maps-2050.md 4.5, MK-2): route counts and chokepoint widths, tech distance, contested share, the symmetry residual. Each check has a map that
// fails it (4.6 criterion 3); deleting the check's code makes the test fail (the mutation proofs are recorded in LAST_CHAT.md).
import { describe, expect, it } from 'vitest';
import { PASS_BLOCK, analyze, compile, symmetryOf } from '../src';
import type { MapSrcFolder } from '../src';
import { cloneFolder } from '../src';
import { analyzeCompiled, compiledOf, folderOf, palette, settingsOf } from './helpers';
import { generateMap } from '../src';
import { biome } from './helpers';

const techPalette = { ...palette, tech: [{ role: 'income', template: 'fx.SupplyDock' }] };

/** Everything impassable but the pads and a band `radius` cells either side of the given lane polylines: the map reduced to those lanes. */
function bandOnly(f0: MapSrcFolder, lanes: readonly (readonly [number, number][])[], radius: number): MapSrcFolder {
  const f = cloneFolder(f0);
  const { samplesX: sx, border } = f.doc.grid;
  const cx = sx - 1;
  const keep = new Set<number>();
  const mark = (x: number, y: number, rad: number): void => { for (let dj = -rad; dj <= rad; dj++) for (let di = -rad; di <= rad; di++) keep.add((Math.floor(y / 10) + border + dj) * cx + Math.floor(x / 10) + border + di); };
  for (const pts of lanes) for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i] as [number, number];
    const b = pts[i + 1] as [number, number];
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 4);
    for (let q = 0; q <= n; q++) mark(a[0] + ((b[0] - a[0]) * q) / n, a[1] + ((b[1] - a[1]) * q) / n, radius);
  }
  for (const p of f.doc.players) for (let a = -37; a <= 37; a++) for (let b = -37; b <= 37; b++) if (Math.hypot(a, b) <= 36) mark(p.start[0] + a * 10, p.start[1] + b * 10, 0);
  for (let k = 0; k < f.passability.length; k++) if (!keep.has(k)) f.passability[k] = PASS_BLOCK;
  return f;
}

const centreLanes = (f: MapSrcFolder): [number, number][][] => f.doc.ai.lanes.filter((l) => l.role === 'center').map((l) => l.points);

describe('routes and chokepoints', () => {
  it('a generated medium map has two or more routes between its bases and each is a corridor of at least 4 cells', async () => {
    const r = analyzeCompiled(await compiledOf(5, { size: 'M' }));
    const routes = r.perStart[0]!.routes[0]!;
    expect(routes.count).toBeGreaterThanOrEqual(2);
    expect(routes.narrowest.every((w) => w >= 4)).toBe(true);
    expect(routes.lengths.length).toBe(routes.count);
    expect(r.warnings.map((w) => w.code)).not.toContain('routes-few');
  });

  it('a map reduced to one lane has one route and a routes-few warning on a medium map', async () => {
    const f = bandOnly(folderOf(5, { size: 'M' }), centreLanes(folderOf(5, { size: 'M' })), 8);
    const r = analyzeCompiled(await compile(f, { palette }));
    expect(r.perStart[0]!.routes[0]!.count).toBe(1);
    expect(r.warnings.map((w) => w.code)).toContain('routes-few');
  });

  it('a corridor is measured: the narrowest point of a lane 17 cells wide is more than that of one 7 cells wide', async () => {
    const f0 = folderOf(5, { size: 'M' });
    const wide = analyzeCompiled(await compile(bandOnly(f0, centreLanes(f0), 8), { palette })).perStart[0]!.routes[0]!;
    const thin = analyzeCompiled(await compile(bandOnly(f0, centreLanes(f0), 3), { palette })).perStart[0]!.routes[0]!;
    expect(wide.count).toBe(1);
    expect(thin.count).toBe(1);
    expect(wide.narrowest[0]).toBeGreaterThan((thin.narrowest[0] as number) + 5);
    expect(thin.narrowest[0]).toBeGreaterThanOrEqual(4);
  });

  it('a lane too narrow for a corridor of 4 cells is no route: route-narrow names the two bases', async () => {
    const f0 = folderOf(5, { size: 'M' });
    const r = analyzeCompiled(await compile(bandOnly(f0, centreLanes(f0), 2), { palette }));
    const found = r.errors.find((e) => e.code === 'route-narrow');
    expect(found?.message).toMatch(/no corridor 4 cells wide or more joins start 1 and start 2/);
  });
});

describe('tech buildings', () => {
  it('are placed at contested places, owned by the civilian player, with equal distances; a tech building moved onto one base breaks the bar', async () => {
    const f = generateMap({ settings: settingsOf(8, { size: 'M', tech: 'many' }), palette: techPalette, biome });
    const techs = f.doc.objects.filter((o) => o.template === 'fx.SupplyDock' && o.owner === 'civilian');
    expect(techs.length).toBeGreaterThanOrEqual(2);
    const c = await compile(f, { palette: techPalette });
    const r = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash }, { palette: techPalette, symmetry: symmetryOf(f.doc) });
    expect(r.perStart.every((p) => p.techDistance !== null)).toBe(true);
    expect(r.warnings.map((w) => w.code)).not.toContain('tech-distance');
    // move one tech building next to start 1
    const g = cloneFolder(f);
    const t = g.doc.objects.find((o) => o.template === 'fx.SupplyDock' && o.owner === 'civilian')!;
    const s1 = g.doc.players[0]!.start;
    t.pos = [s1[0] + 90, s1[1] + 90];
    for (const o of g.doc.objects) if (o !== t && o.owner === 'civilian') o.pos = [g.doc.players[1]!.start[0] - 40, g.doc.players[1]!.start[1] - 40];
    const c2 = await compile(g, { palette: techPalette });
    const r2 = analyze({ map: c2.map, heights: c2.heights, cliffs: c2.cliffs, logicHash: c2.logicHash }, { palette: techPalette });
    expect(r2.warnings.map((w) => w.code)).toContain('tech-distance');
  });

  it('with no tech role in the palette none is placed and no tech distance is reported', async () => {
    const r = analyzeCompiled(await compiledOf(3));
    expect(r.perStart.every((p) => p.techDistance === null)).toBe(true);
  });
});

describe('contested share and the supply near each start', () => {
  it('a symmetric map gives every start the same share; a map where one start owns the contested sites fails the bar', async () => {
    const r = analyzeCompiled(await compiledOf(4, { size: 'M', players: 4 }));
    const shares = r.perStart.map((p) => p.contested);
    expect(Math.max(...shares) - Math.min(...shares)).toBeLessThan(0.5);
    // move every neutral supply site next to start 1
    const f = cloneFolder(folderOf(4, { size: 'M', players: 4 }));
    const s1 = f.doc.players[0]!.start;
    f.doc.objects.forEach((o, i) => { if (o.owner === 'neutral') o.pos = [s1[0] + 60 + (i % 5) * 50, s1[1] - 60 - Math.floor(i / 5) * 50]; });
    const bad = analyzeCompiled(await compile(f, { palette }), false);
    expect(bad.errors.map((e) => e.code)).toEqual(expect.arrayContaining(['contested-share']));
  });
});

describe('the symmetry residual', () => {
  it('is zero for an exact group, and small for a rotation the grid cannot hold (3 players)', async () => {
    expect(analyzeCompiled(await compiledOf(1)).symmetryResidual).toBe(0);
    const c3 = analyzeCompiled(await compiledOf(6, { size: 'M', players: 3 }));
    expect(c3.symmetryResidual).not.toBeNull();
    expect(c3.symmetryResidual as number).toBeLessThan(0.03);
  });

  it('a map changed on one side only has a residual, and over 1% it is a warning', async () => {
    const f = cloneFolder(folderOf(1));
    const { samplesX: sx, border } = f.doc.grid;
    const cx = sx - 1;
    // forbid a block of 40 x 40 cells in the south-west quarter, away from the lanes' ends
    for (let j = 0; j < 40; j++) for (let i = 0; i < 40; i++) f.passability[(border + 10 + j) * cx + border + 10 + i] = PASS_BLOCK;
    const r = analyzeCompiled(await compile(f, { palette }));
    expect(r.symmetryResidual as number).toBeGreaterThan(0.01);
    expect(r.warnings.map((w) => w.code)).toContain('symmetry-residual');
  });

  it('a Wild map has no residual (it was not made symmetric) and a map without lineage skips the check by name', async () => {
    const c = await compile(generateMap({ settings: settingsOf(3, { symmetry: 'none' }), palette, biome }), { palette });
    expect(analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: '' }, { palette, symmetry: { symmetry: 'none', players: 2 } }).symmetryResidual).toBeNull();
    expect(analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: '' }, { palette }).skipped).toContain('symmetry');
  });
});
