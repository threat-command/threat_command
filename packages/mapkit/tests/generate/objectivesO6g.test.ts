// Objectives slice O6g (generator 1.9.0, not shipped): a cannon (or pair) that covers every ground route between neighbouring bases turns a map into "nobody can attack until someone takes
// the cannon" (merge owner, 2026-12-13). The analyser walks the sim's own classified grid with every cannon's reach removed and a route must still join each pair of neighbouring starts; the
// generator filters its cannon placements by the same rule (a fair single first, then a two player mirrored pair, then no cannon) and reports why. These tests are the named regressions: a map
// whose single cannon covers the only route gets the finding, the same map with the cannon off the route does not, and the generated two player Small seed 1 map ships a cannon that leaves a
// route free. The rules view (reach and footprints) lives in the palette and is pinned to the committed ruleset here, so O4d's art change cannot leave stale numbers behind.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createPathProbe, fromMapPack } from '@threat-command/sim';
import type { MapSrcV0, PtV0 } from '@threat-command/packs';
import { analyze, compile, generateChecked, symmetryOf } from '../../src';
import type { MapSrcFolder } from '../../src';
import { OBJECTIVE_ROLES, freeGroundRoute, measureObjectives, neighbourPairs, objectiveFindings } from '../../src/analyze/objectives';
import { distanceField, markDecks } from '../../src/analyze/fields';
import { biome2050, palette, palette2050, settingsOf } from '../helpers';

const RULES = palette2050.objectiveRules as NonNullable<(typeof palette2050)['objectiveRules']>;

/** A 1600 x 1400 test map whose only vehicle-wide ground is one horizontal corridor: the bases at (100, 200) and (1500, 200) are joined by it and by nothing else. */
async function corridor(): Promise<{ probe: ReturnType<typeof createPathProbe>; starts: PtV0[] }> {
  const cellsX = 160;
  const cellsY = 140;
  const border = 2;
  const sx = cellsX + 1 + 2 * border;
  const sy = cellsY + 1 + 2 * border;
  const doc: MapSrcV0 = {
    schema: 'gen.map-src/0',
    meta: { id: 'test.corridor', title: 'Corridor', author: 'test', description: '', game: 'fixture', requires: { palette: 'fixture', world: null }, sizeClass: 'custom', biome: 'generic.temperate', timeOfDay: 'morning', weather: 'normal', lineage: { generator: null, from: null } },
    grid: { samplesX: sx, samplesY: sy, border },
    textures: [{ type: 't.A', tilesAcross: 2 }],
    players: [{ start: [100, 200], team: null }, { start: [1500, 200], team: null }],
    objects: [], water: [], roads: [], bridges: [],
    ai: { auto: false, paths: [], areas: [], lanes: [] },
    lighting: null,
  };
  const height = new Uint16Array(sx * sy).fill(256 * 40);
  const passability = new Uint8Array((sx - 1) * (sy - 1)).fill(1);
  // seven rows of open ground: the compiler's cliff edge leaves five clear cells, the corridor the route metrics call wide enough (4 cells)
  for (let j = 19; j <= 25; j++) for (let i = 0; i < sx - 1; i++) passability[j * (sx - 1) + i] = 0;
  const folder: MapSrcFolder = { doc, height, paint: new Uint8Array(sx * sy), passability };
  const compiled = await compile(folder, { palette });
  const probe = createPathProbe(fromMapPack(compiled.mapInput()));
  return { probe, starts: [[100, 200], [1500, 200]] };
}

/**
 * The corridor of `corridor()` with a wall across it between the first start and the cannon, and a bypass north of it: the two starts are exactly as far from the cannon in a straight
 * line (700 each), but the first start's ground route is 818.89 units and the second's 700.00, so only a ground-route check can tell them apart.
 */
async function detour(): Promise<{ probe: ReturnType<typeof createPathProbe>; starts: PtV0[] }> {
  const cellsX = 160;
  const cellsY = 140;
  const border = 2;
  const sx = cellsX + 1 + 2 * border;
  const sy = cellsY + 1 + 2 * border;
  const doc: MapSrcV0 = {
    schema: 'gen.map-src/0',
    meta: { id: 'test.detour', title: 'Detour', author: 'test', description: '', game: 'fixture', requires: { palette: 'fixture', world: null }, sizeClass: 'custom', biome: 'generic.temperate', timeOfDay: 'morning', weather: 'normal', lineage: { generator: null, from: null } },
    grid: { samplesX: sx, samplesY: sy, border },
    textures: [{ type: 't.A', tilesAcross: 2 }],
    players: [{ start: [100, 200], team: null }, { start: [1500, 200], team: null }],
    objects: [], water: [], roads: [], bridges: [],
    ai: { auto: false, paths: [], areas: [], lanes: [] },
    lighting: null,
  };
  const height = new Uint16Array(sx * sy).fill(256 * 40);
  const passability = new Uint8Array((sx - 1) * (sy - 1)).fill(1);
  const open = (i0: number, i1: number, j0: number, j1: number): void => { for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) passability[j * (sx - 1) + i] = 0; };
  // the corridor of `corridor()`, the wall across it, and the bypass north of the wall (7 rows and 5-column connectors, so the compiler's cliff ring leaves clear ground)
  open(0, sx - 2, 19, 25);
  for (let j = 19; j <= 25; j++) for (let i = 32; i <= 34; i++) passability[j * (sx - 1) + i] = 1;
  open(26, 40, 8, 14);
  open(26, 30, 8, 25);
  open(36, 40, 8, 25);
  const folder: MapSrcFolder = { doc, height, paint: new Uint8Array(sx * sy), passability };
  const compiled = await compile(folder, { palette });
  const source = fromMapPack(compiled.mapInput());
  const probe = createPathProbe(source);
  markDecks(probe, source.bridges ?? []);
  return { probe, starts: [[100, 200], [1500, 200]] };
}

const CACHED = corridor();
const DETOUR = detour();
const okGround = { isClear: () => true, reachable: () => true };
const cannonFinding = (findings: { code: string; severity: string; message: string }[]): typeof findings => findings.filter((f) => f.code === 'objective-cannon-route');
const groundFinding = (findings: { code: string; severity: string; message: string }[]): typeof findings => findings.filter((f) => f.code === 'objective-cannon-ground');

describe('a cannon that covers every ground route between neighbouring bases (slice O6g)', () => {
  it('is an error on a generated map when the single cannon sits on the only route, and the finding names the pair and the cannon', async () => {
    const { probe, starts } = await CACHED;
    const sec = measureObjectives([{ role: 'cannon', pos: [800, 200] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    const found = cannonFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: true }));
    expect(found.length).toBe(1);
    expect(found[0]?.severity).toBe('error');
    expect(found[0]?.message).toContain('start 1 and start 2');
    expect(found[0]?.message).toContain('(800, 200)');
    // the reach is the rules' range plus the cannon's own bounding circle: 480 + sqrt(28^2 + 16^2) = 512
    expect(found[0]?.message).toContain('reach 512');
  });

  it('passes the same map with the cannon moved so one flank is free, and with no cannon', async () => {
    const { probe, starts } = await CACHED;
    const moved = measureObjectives([{ role: 'cannon', pos: [800, 1000] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(cannonFinding(objectiveFindings(moved, starts, okGround, undefined, { probe, rules: RULES, generated: true }))).toEqual([]);
    expect(freeGroundRoute(probe, starts[0] as PtV0, starts[1] as PtV0, [])).toBe(true);
  });

  it('is a warning on a hand-made map (the staging for the hand-placed core maps until they are redrawn)', async () => {
    const { probe, starts } = await CACHED;
    const sec = measureObjectives([{ role: 'cannon', pos: [800, 200] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    const found = cannonFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: false }));
    expect(found.length).toBe(1);
    expect(found[0]?.severity).toBe('warning');
  });
});

describe('a two player map\'s single cannon must be fair by the ground route too (merge owner, 2026-12-13)', () => {
  it('is an error on a generated map when the straight distances are equal but one ground route is over the 5% bar, and the message gives both distances', async () => {
    const { probe, starts } = await DETOUR;
    const sec = measureObjectives([{ role: 'cannon', pos: [800, 200] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    // 700 each in a straight line; the first start's route detours, 818.89 against 700.00 (16.98%)
    expect(sec.spread.cannon).toBe(0);
    const found = groundFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: true }));
    expect(found.length).toBe(1);
    expect(found[0]?.severity).toBe('error');
    expect(found[0]?.message).toContain('818.9');
    expect(found[0]?.message).toContain('700.0');
    expect(found[0]?.message).toContain('17.0%');
  });

  it('is a warning on a hand-made map (the staging for the hand-placed core maps until they are redrawn)', async () => {
    const { probe, starts } = await DETOUR;
    const sec = measureObjectives([{ role: 'cannon', pos: [800, 200] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    const found = groundFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: false }));
    expect(found.length).toBe(1);
    expect(found[0]?.severity).toBe('warning');
  });

  it('passes the corridor map, where both starts reach the cannon over the same ground distance', async () => {
    const { probe, starts } = await CACHED;
    const sec = measureObjectives([{ role: 'cannon', pos: [800, 200] }], starts, 390, [1600, 1400], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>;
    expect(groundFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: true }))).toEqual([]);
    expect(groundFinding(objectiveFindings(sec, starts, okGround, undefined, { probe, rules: RULES, generated: false }))).toEqual([]);
  });
});

describe('the neighbouring starts the route rule judges', () => {
  it('are the ring neighbours: one pair on a two player map, four on a four-way one', () => {
    expect(neighbourPairs([[400, 1000], [1600, 1000]])).toEqual([[0, 1]]);
    expect(neighbourPairs([[400, 1000], [1600, 1000], [1000, 400], [1000, 1600]])).toEqual([[1, 3], [0, 3], [0, 2], [1, 2]]);
  });
});

describe('the palette carries the rules\' view, pinned to the committed ruleset (so O4d\'s art change cannot leave stale numbers)', () => {
  const read = (file: string): { entries: Record<string, unknown>[] } => JSON.parse(readFileSync(new URL(`../../../../content/packs/u2050-rules/rules/${file}`, import.meta.url), 'utf8')) as { entries: Record<string, unknown>[] };
  const objects = read('objects.json').entries;
  const weapons = read('weapons.json').entries;

  it('each structure\'s geometry is the ruleset\'s body, and each armed role\'s range its largest weapon range', () => {
    const paletteIds = palette2050.objectives as NonNullable<(typeof palette2050)['objectives']>;
    for (const role of OBJECTIVE_ROLES) {
      const object = objects.find((o) => o['id'] === paletteIds[role]);
      expect(object, `${role} is in the ruleset`).toBeDefined();
      const geometry = object?.['geometry'] as { shape: string; majorRadius: number; minorRadius: number; height: number };
      expect(RULES.geometry[role], `${role} geometry`).toEqual({ shape: geometry.shape, majorRadius: geometry.majorRadius, minorRadius: geometry.minorRadius, height: geometry.height });
      const sets = (object?.['weaponSets'] ?? []) as { weapons: { ref: string }[] }[];
      const ranges = sets.flatMap((s) => s.weapons.map((w) => {
        const weapon = weapons.find((x) => x['id'] === w.ref);
        return weapon === undefined ? undefined : (weapon['range'] as number);
      })).filter((r): r is number => r !== undefined);
      if (ranges.length > 0) expect(RULES.range[role], `${role} range`).toBe(Math.max(...ranges));
      else expect(RULES.range[role], `${role} has no weapon`).toBeUndefined();
    }
  });
});

describe('the generated two player Small seed 1 map (the AI result the ruling names)', () => {
  it('ships one off-centre cannon that leaves a ground route free, and no objective finding', async () => {
    const r = generateChecked({ settings: settingsOf(1, { biome: 'u2050.temperate', players: 2, size: 'S' }), palette: palette2050, biome: biome2050, version: '1.9.0' });
    expect(r.passed).toBe(true);
    const compiled = await compile(r.folder, { palette: palette2050 });
    const report = analyze({ map: compiled.map, heights: compiled.heights, cliffs: compiled.cliffs, logicHash: compiled.logicHash, textureCount: compiled.look.textures.length, roads: compiled.roads }, { palette: palette2050, symmetry: symmetryOf(r.folder.doc) });
    expect(report.errors.map((e) => `${e.code}: ${e.message}`)).toEqual([]);
    const cannon = (palette2050.objectives as NonNullable<(typeof palette2050)['objectives']>).cannon;
    const cannons = r.folder.doc.objects.filter((o) => o.template === cannon).map((o) => o.pos);
    expect(cannons.length, 'one cannon (the base map had one on the only route at the route metrics\' width)').toBe(1);
    const side = (r.folder.doc.grid.samplesX - 1 - 2 * r.folder.doc.grid.border) * 10;
    expect(Math.hypot((cannons[0] as PtV0)[0] - side / 2, (cannons[0] as PtV0)[1] - side / 2), `off-centre: ${JSON.stringify(cannons[0])}`).toBeGreaterThan(100);
    expect(report.warnings.filter((w) => w.code === 'objective-cannon-route')).toEqual([]);
    expect(report.warnings.filter((w) => w.code === 'objective-cannon-ground')).toEqual([]);
    // the numbers of this rules view (cannon 28 by 16): the straight-line spread is 0.084%, the ground-route spread 4.115% (inside the 5% bar), measured with the analyser's own
    // 16-step field over the sim's classified grid (10 world units a cell, bridge decks included) to the cannon's cell
    const source = fromMapPack(compiled.mapInput());
    const probe = createPathProbe(source);
    markDecks(probe, source.bridges ?? []);
    const target = probe.cellOf((cannons[0] as PtV0)[0], (cannons[0] as PtV0)[1]);
    const starts = r.folder.doc.players.map((p) => p.start as PtV0);
    const ground = starts.map((s) => distanceField(probe, probe.cellOf(s[0], s[1]))[target] as number);
    const straight = starts.map((s) => Math.hypot((cannons[0] as PtV0)[0] - s[0], (cannons[0] as PtV0)[1] - s[1]));
    expect(ground.map((d) => Number(d.toFixed(2)))).toEqual([934.85, 897.9]);
    expect(straight.map((d) => Number(d.toFixed(2)))).toEqual([883.03, 883.77]);
    expect((Math.max(...ground) - Math.min(...ground)) / Math.min(...ground)).toBeCloseTo(0.041152, 6);
    expect(groundFinding(objectiveFindings(measureObjectives([{ role: 'cannon', pos: cannons[0] as PtV0 }], starts, 390, [side, side], undefined, RULES) as NonNullable<ReturnType<typeof measureObjectives>>, starts, okGround, undefined, { probe, rules: RULES, generated: true }))).toEqual([]);
  }, 600_000);
});
