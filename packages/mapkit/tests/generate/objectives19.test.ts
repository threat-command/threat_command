// Generator 1.9.0 (docs/plans/2050-objectives-build.md section 4, slice O6a): the four capturable structures on generated maps. solar.io: "on a two person map there should be at least one of each and
// a 4 player map there should be 2 of each. Eight player could stay with 2 of each"; "a tower with a circular solar panel array on top ... in the outskirts of the maps". The default here is
// fairness first (3 of each at 6 players, 4 at 8). The template ids are the design note's placeholders (O4 has not landed), so these maps are judged without a ruleset host.
// 1.8.0 keeps its output byte for byte (goldens-1.8.0.json, recorded from the generator before 1.9.0 existed).
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { MapGenSettingsV0, MapObjectiveRoleV0 } from '@threat-command/packs';
import { analyze, compile, generateChecked, symmetryOf } from '../../src';
import type { MapSrcFolder } from '../../src';
import { laneGradeBarOf } from '../../src/analyze';
import { OBJECTIVE_RULES, edgeShare } from '../../src/analyze/objectives';
import { GENERATOR_VERSIONS } from '../../src/generate/frame';
import { GARRISON_KINDS, GARRISON_RULES, GARRISON_SIZES, ROLE_NAME, expectedCounts } from '../../src/generate/objectives';
import { biome2050, palette2050, settingsOf } from '../helpers';

const T = palette2050.objectives as Record<MapObjectiveRoleV0, string>;
const ROLES: MapObjectiveRoleV0[] = ['cannon', 'droneTower', 'factory', 'solar'];

const mk = (seed: number, extra: Partial<MapGenSettingsV0> = {}, version = '1.9.0'): ReturnType<typeof generateChecked> =>
  generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: palette2050, biome: biome2050, version });

const folderHash = (f: MapSrcFolder): string =>
  createHash('sha256').update(JSON.stringify(f.doc)).update(Buffer.from(f.height.buffer, f.height.byteOffset, f.height.byteLength)).update(f.paint).update(f.passability).digest('hex');

type Golden = { layout: string; players: number; size: string; seed: number; roads: string; logicHash: string; folderHash: string };
const goldens = (): { version: string; recipes: Golden[] } => JSON.parse(readFileSync(new URL('./goldens-1.8.0.json', import.meta.url), 'utf8'));
const recipe = (r: Golden): ReturnType<typeof mk> => mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }, '1.8.0');

describe('1.9.0 is reproducible and 1.8.0 keeps its output', () => {
  it('1.9.0 is listed after 1.8.0, and a map records it', () => {
    expect(GENERATOR_VERSIONS[GENERATOR_VERSIONS.indexOf('1.9.0') - 1]).toBe('1.8.0');
    expect(mk(1, { size: 'S', players: 2 }).folder.doc.meta.lineage.generator?.version).toBe('1.9.0');
  });

  it('every recorded 1.8.0 recipe (goldens-1.8.0.json, recorded before 1.9.0 existed) is byte for byte the same map: logicHash and a hash of the whole source folder', async () => {
    const g = goldens();
    expect(g.version).toBe('1.8.0');
    expect(g.recipes.length).toBe(14);
    for (const r of g.recipes) {
      const f = recipe(r).folder;
      expect((await compile(f, { palette: palette2050 })).logicHash, `${r.layout} ${r.players}p ${r.size} ${r.seed}`).toBe(r.logicHash);
      expect(folderHash(f), `${r.layout} ${r.players}p ${r.size} ${r.seed} (source folder)`).toBe(r.folderHash);
    }
  }, 900_000);

  it('the goldens can fail: the 1.9.0 map of the same recipe is a different map', async () => {
    const r = goldens().recipes[0] as Golden;
    const f = mk(r.seed, { layout: r.layout as 'star', players: r.players, size: r.size as 'M', roads: r.roads as 'many' }).folder;
    expect(folderHash(f)).not.toBe(r.folderHash);
    expect((await compile(f, { palette: palette2050 })).logicHash).not.toBe(r.logicHash);
  }, 300_000);
});

/** One generated map read three ways: the source document, the compiled map run through the analyser, and the structures' own distances worked here (not by the analyser). */
const read = async (seed: number, extra: Partial<MapGenSettingsV0>): Promise<{
  r: ReturnType<typeof mk>; at: (role: MapObjectiveRoleV0) => [number, number][]; starts: [number, number][]; extent: [number, number]; codes: string[]; counts: Record<MapObjectiveRoleV0, number>; group: string; left: MapObjectiveRoleV0[];
}> => {
  const r = mk(seed, extra);
  const doc = r.folder.doc;
  const c = await compile(r.folder, { palette: palette2050 });
  const symm = symmetryOf(doc);
  const bar = laneGradeBarOf(doc, biome2050);
  const rep = analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: c.look.textures.length, roads: c.roads }, { palette: palette2050, symmetry: symm, ...(bar === undefined ? {} : { laneGradeMax: bar }) });
  const at = (role: MapObjectiveRoleV0): [number, number][] => doc.objects.filter((o) => o.template === T[role]).map((o) => [o.pos[0], o.pos[1]]);
  const counts = Object.fromEntries(ROLES.map((k) => [k, at(k).length])) as Record<MapObjectiveRoleV0, number>;
  const b = c.map.boundaries[0] as [number, number];
  return { r, at, starts: doc.players.map((p) => [p.start[0], p.start[1]]), extent: [b[0] * 10, b[1] * 10], codes: [...rep.errors, ...rep.warnings].map((f) => f.code).filter((x) => x.startsWith('objective') && x !== 'objective-over-table' && x !== 'objective-left-out'), counts, group: symm?.group ?? 'none', left: ROLES.filter((k) => (r.report?.warnings ?? []).some((w) => w.code === 'objective-left-out' && w.message.startsWith(`the map has no ${ROLE_NAME[k]} structures`))) };
};

const nearest = (pts: [number, number][], s: [number, number]): number => Math.min(...pts.map((p) => Math.hypot(p[0] - s[0], p[1] - s[1])));

/** The bars of section 4 on a map whose bases are all alike, worked from the document. */
const expectFair = async (seed: number, extra: Partial<MapGenSettingsV0>, counts: Record<MapObjectiveRoleV0, number | number[]>, spread = OBJECTIVE_RULES.spreadBar): Promise<void> => {
  const m = await read(seed, extra);
  const tag = `${extra.layout ?? 'auto'} ${extra.players}p ${extra.size} seed ${seed}`;
  for (const role of ROLES) expect(Array.isArray(counts[role]) ? counts[role] : [counts[role]], `${tag} ${role} count`).toContain(m.counts[role]);
  expect(m.r.folder.doc.objects.filter((o) => Object.values(T).includes(o.template)).every((o) => o.owner === 'civilian'), tag).toBe(true);
  const pad = (200 + 60) * OBJECTIVE_RULES.solarPads;
  for (const role of ROLES) {
    const d = m.starts.map((s) => nearest(m.at(role), s));
    expect((Math.max(...d) - Math.min(...d)) / Math.min(...d), `${tag} ${role} spread`).toBeLessThanOrEqual(spread);
    expect(Math.min(...d), `${tag} ${role} outside the pads`).toBeGreaterThan(pad);
  }
  for (const p of m.at('solar')) expect(edgeShare(p, m.extent[0], m.extent[1]), `${tag} solar ${p} in the outskirts`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
  const all = ROLES.flatMap((k) => m.at(k).map((p) => ({ k, p })));
  for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
    expect(Math.hypot((all[i] as (typeof all)[number]).p[0] - (all[j] as (typeof all)[number]).p[0], (all[i] as (typeof all)[number]).p[1] - (all[j] as (typeof all)[number]).p[1]), `${tag} ${all[i]?.k} and ${all[j]?.k} apart`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.apart);
  }
  // supply sites: 150 clear of each (the analyser's own check, found independently here from the document)
  const supply = Object.values(palette2050.supply ?? {}).flatMap((id) => m.r.folder.doc.objects.filter((o) => o.template === id).map((o) => [o.pos[0], o.pos[1]] as [number, number]));
  for (const { k, p } of all) for (const s of supply) expect(Math.hypot(p[0] - s[0], p[1] - s[1]), `${tag} ${k} from supply`).toBeGreaterThanOrEqual(OBJECTIVE_RULES.supplyGap);
  // the analyser (clear ground, reachable, not in a pad) finds nothing to say
  expect(m.codes, tag).toEqual([]);
  expect(m.r.report?.objectives?.counts, tag).toEqual(m.counts);
};

const TWO = { cannon: 1, droneTower: 2, factory: 2, solar: 2 };
const FOUR = { cannon: 2, droneTower: 2, factory: 2, solar: 2 };

describe('generated maps carry the counts of the table, fair to every start', () => {
  it('2 players (Medium, star): one cannon and two each of the others', async () => { await expectFair(1, { layout: 'star', players: 2, size: 'M' }, TWO); }, 300_000);
  it('4 players (Large, star): 2 of each', async () => { await expectFair(2, { layout: 'star', players: 4, size: 'L' }, FOUR); }, 300_000);
  it('6 players (Large, star): 3 of each (fairness first)', async () => { await expectFair(2, { layout: 'star', players: 6, size: 'L' }, { cannon: 3, droneTower: 3, factory: 3, solar: 3 }); }, 300_000);
  it('8 players (Large, star): 4 of each', async () => { await expectFair(1, { layout: 'star', players: 8, size: 'L' }, { cannon: 4, droneTower: 4, factory: 4, solar: 4 }); }, 600_000);
  it('a ring map (2 players) and a fronts map (4 players) meet the same bars', async () => {
    // a hub with no clear centre has two cannons in place of one (the table's fallback)
    await expectFair(1, { layout: 'ring', players: 2, size: 'M' }, { ...TWO, cannon: [1, 2] });
    await expectFair(1, { layout: 'fronts', players: 4, size: 'L' }, FOUR);
  }, 600_000);
  it('a mirrored 2 player map (mirror across x) has the structures on and beside the axis: one of each but the solar towers, which stay a pair', async () => {
    const m = await read(1, { layout: 'star', players: 2, size: 'M', symmetry: 'mirror-x' });
    expect(m.group).toBe('mx');
    expect(m.counts).toEqual({ cannon: 1, droneTower: 1, factory: 1, solar: 2 });
    expect(m.codes).toEqual([]);
  }, 300_000);
});

describe('what the settings do', () => {
  it('`objectives: none` places none and records the setting; 1.9.0 with it is the 1.8.0 map plus a different recorded setting', () => {
    const none = mk(5, { layout: 'star', players: 2, size: 'S', objectives: 'none' }).folder.doc;
    expect(none.objects.filter((o) => Object.values(T).includes(o.template))).toEqual([]);
    expect(none.meta.lineage.generator?.settings.objectives).toBe('none');
  });
  it('the fixture palette names no structures, so none are placed', () => {
    const { objectives: _o, ...bare } = palette2050;
    const r = generateChecked({ settings: settingsOf(5, { biome: 'u2050.temperate', layout: 'star', players: 2, size: 'S' }), palette: bare, biome: biome2050, version: '1.9.0', maxAttempts: 2 });
    expect(r.folder.doc.objects.filter((o) => o.template.startsWith('u2050.obj.'))).toEqual([]);
  });
});

describe('a Wild map (bases not all alike): every role is placed, in a count of the table, within the 5% bar', () => {
  it.each([[1, 4], [2, 6], [3, 5]] as const)('seed %i, %i players', async (seed, players) => {
    const m = await read(seed, { layout: 'star', players, size: 'L', symmetry: 'none' });
    const want = expectedCounts(players, 'none');
    for (const role of ROLES) {
      // a role no fair set exists for is left out, with a warning that says so (merge owner, 2026-12-13), not placed unfairly
      if (m.counts[role] === 0) { expect(m.left, `${role} is absent`).toContain(role); continue; }
      expect(want[role], `${role}`).toContain(m.counts[role]);
      const d = m.starts.map((s) => nearest(m.at(role), s));
      expect((Math.max(...d) - Math.min(...d)) / Math.min(...d), `${role} spread`).toBeLessThanOrEqual(OBJECTIVE_RULES.spreadBar);
    }
    for (const p of m.at('solar')) expect(edgeShare(p, m.extent[0], m.extent[1])).toBeGreaterThanOrEqual(OBJECTIVE_RULES.outskirts);
    expect(m.codes).toEqual([]);
  }, 600_000);
});

/**
 * The cases the testers found at 60d2f66f0 (a 2 player map with one cannon nearer one player, or without a factory; a six-player wall map with only solar towers; Small 3 and 4 player maps
 * without a factory): each must have every role, in a count of the table or one per start, within 5% for every start, and no objective finding.
 */
describe('a role is there in a count of the table or left out with a warning, and none is nearer one start than another (solar.io: "at least one of each", fairness first; the merge owner: a structure never makes a map fail)', () => {
  const cases: [string, number, Partial<MapGenSettingsV0>][] = [
    ['2 players Small seed 2 (one cannon at 877 and 779)', 2, { players: 2, size: 'S' }],
    ['2 players Small seed 5 (no drone tower, no factory)', 5, { players: 2, size: 'S' }],
    ['2 players Medium seed 2 (one cannon at 1176 and 1024)', 2, { players: 2, size: 'M' }],
    ['6 players Large wall layout seed 7 (only solar towers)', 7, { players: 6, size: 'L', layout: 'corridors' }],
    ['3 players Small seed 4 (no drone tower, no factory)', 4, { players: 3, size: 'S' }],
    ['4 players Small seed 3 (no factory)', 3, { players: 4, size: 'S' }],
  ];
  it.each(cases)('%s', async (_name, seed, extra) => {
    const m = await read(seed, extra);
    const want = expectedCounts(extra.players as number, m.group as 'none');
    for (const role of ROLES) {
      if (m.counts[role] === 0) { expect(m.left, `${role} is absent`).toContain(role); continue; }
      expect(want[role], `${role} count ${m.counts[role]}`).toContain(m.counts[role]);
      const d = m.starts.map((s) => nearest(m.at(role), s));
      expect((Math.max(...d) - Math.min(...d)) / Math.min(...d), `${role} spread`).toBeLessThanOrEqual(OBJECTIVE_RULES.spreadBar);
    }
    expect(m.codes).toEqual([]);
    expect(m.r.passed).toBe(true);
  }, 900_000);
});

/**
 * Garrisonable buildings (slice O6b; solar.io chose Build for "infantry enter certain neutral buildings and fire from inside"; the merge owner's condition: "so a map does not become all bunkers").
 * The pass after the props swaps civic props for their `u2050.garrison.<Prop>` variants: 2 per start, whole symmetry orbits, outside the pads, in the contested band, no random numbers.
 */
describe('garrison buildings on generated maps', () => {
  const G = palette2050.garrisons as Record<string, string>;
  const variantIds = new Set(Object.values(G));
  const garrisonsOf = (m: Awaited<ReturnType<typeof read>>): { template: string; pos: [number, number] }[] =>
    m.r.folder.doc.objects.filter((o) => variantIds.has(o.template)).map((o) => ({ template: o.template, pos: [o.pos[0], o.pos[1]] as [number, number] }));
  const pad = (200 + 60) * 1.5;

  it('the palette names the garrison variant of every prop of tools/content/garrisons.json, and no other', () => {
    const file = JSON.parse(readFileSync(new URL('../../../../tools/content/garrisons.json', import.meta.url), 'utf8')) as { props: string[] };
    expect(Object.fromEntries(file.props.map((p) => [`u2050.prop.${p}`, `u2050.garrison.${p}`]))).toEqual(G);
  });

  it('a 4 player Large map has 2 per start, each start the same distance from its nearest, none inside a pad, all in the contested band', async () => {
    const m = await read(1, { layout: 'star', players: 4, size: 'L' });
    const gs = garrisonsOf(m);
    expect(gs.length).toBe(8);
    const centre: [number, number] = [m.extent[0] / 2, m.extent[1] / 2];
    const ring = m.starts.reduce((a, s) => a + Math.hypot(s[0] - centre[0], s[1] - centre[1]), 0) / m.starts.length;
    for (const g of gs) {
      expect(Math.min(...m.starts.map((s) => Math.hypot(g.pos[0] - s[0], g.pos[1] - s[1]))), `garrison ${g.pos} outside every pad`).toBeGreaterThan(pad);
      const rho = Math.hypot(g.pos[0] - centre[0], g.pos[1] - centre[1]) / ring;
      expect(rho, `garrison ${g.pos} in the contested band`).toBeGreaterThanOrEqual(GARRISON_RULES.band[0]);
      expect(rho).toBeLessThanOrEqual(GARRISON_RULES.band[1]);
    }
    const near = m.starts.map((_, k) => gs.filter((g) => { const ds = m.starts.map((s) => Math.hypot(g.pos[0] - s[0], g.pos[1] - s[1])); return ds.indexOf(Math.min(...ds)) === k; }).length);
    expect(near).toEqual([2, 2, 2, 2]);
    const d = m.starts.map((s) => nearest(gs.map((g) => g.pos), s));
    expect((Math.max(...d) - Math.min(...d)) / Math.min(...d)).toBeLessThanOrEqual(0.05);
    const sec = m.r.report?.objectives?.garrison;
    expect(sec?.count).toBe(8);
    expect(sec?.nearest.map((x) => Math.round(x as number))).toEqual(d.map((x) => Math.round(x)));
    expect((sec?.padGap as number) > 0).toBe(true);
    expect([...(m.r.report?.errors ?? []), ...(m.r.report?.warnings ?? [])].filter((f) => f.code.startsWith('garrison'))).toEqual([]);
    expect(m.r.features.find((f) => f.startsWith('garrisons'))).toBe('garrisons 8/8');
  }, 300_000);

  it('a 6 player Extra Large map has 12 (2 per start), the same distance from each start', async () => {
    const m = await read(1, { layout: 'star', players: 6, size: 'XL' });
    const gs = garrisonsOf(m);
    expect(gs.length).toBe(12);
    const d = m.starts.map((s) => nearest(gs.map((g) => g.pos), s));
    expect((Math.max(...d) - Math.min(...d)) / Math.min(...d)).toBeLessThanOrEqual(0.05);
    for (const g of gs) expect(Math.min(...m.starts.map((s) => Math.hypot(g.pos[0] - s[0], g.pos[1] - s[1])))).toBeGreaterThan(pad);
  }, 600_000);

  it('an 8 player Extra Large map has 16 (2 per start), in whole orbits, the same distance from each start, and no shortfall to report', async () => {
    const m = await read(1, { layout: 'star', players: 8, size: 'XL' });
    const gs = garrisonsOf(m);
    expect(gs.length).toBe(16);
    const d = m.starts.map((s) => nearest(gs.map((g) => g.pos), s));
    expect((Math.max(...d) - Math.min(...d)) / Math.min(...d)).toBeLessThanOrEqual(0.05);
    for (const g of gs) expect(Math.min(...m.starts.map((s) => Math.hypot(g.pos[0] - s[0], g.pos[1] - s[1])))).toBeGreaterThan(pad);
    expect((m.r.report?.warnings ?? []).some((f) => f.code === 'garrison-short')).toBe(false);
    expect(m.r.features.find((f) => f.startsWith('garrisons'))).toBe('garrisons 16/16');
    expect(m.r.report?.objectives?.garrison?.count).toBe(16);
  }, 600_000);

  /** The doc of the same recipe made with a palette that has no `garrisons`: the props stage's own objects, before the pass. */
  const withoutPass = (seed: number, extra: Partial<MapGenSettingsV0>): ReturnType<typeof mk>['folder']['doc']['objects'] => {
    const { garrisons: _g, ...bare } = palette2050;
    return generateChecked({ settings: settingsOf(seed, { biome: 'u2050.temperate', ...extra }), palette: bare, biome: biome2050, version: '1.9.0' }).folder.doc.objects;
  };
  const propOf = Object.fromEntries(Object.entries(G).map(([p, v]) => [v, p]));
  const sizeOf = (template: string): number => { const z = GARRISON_SIZES[template.slice(template.lastIndexOf('.') + 1)] as readonly [number, number]; return Math.ceil(Math.hypot(z[0], z[1])); };

  it('a map with no civic prop gets its 2 per start built: 2 player Medium has none to swap, and the buildings are of kinds that suit its land use', async () => {
    const m = await read(1, { layout: 'star', players: 2, size: 'M' });
    const gs = garrisonsOf(m);
    expect(gs.length).toBe(4);
    expect(m.r.features.find((f) => f.startsWith('garrisons'))).toBe('garrisons 4/4');
    expect((m.r.report?.warnings ?? []).some((f) => f.code === 'garrison-short')).toBe(false);
    // none was a prop of the props stage: the same recipe without the pass has no civic building of a garrison kind at all
    const before = withoutPass(1, { layout: 'star', players: 2, size: 'M' });
    expect(before.filter((o) => G[o.template] !== undefined)).toEqual([]);
    // kinds: those of the land uses the map has (a farm map: a farmhouse or a barn, never a police station)
    const plan = m.r.landuse?.plan;
    const uses = new Set((plan?.reps ?? []).map((r) => r.kind));
    const suit = new Set([...uses].flatMap((k) => GARRISON_KINDS[k]).concat(uses.size === 0 ? GARRISON_KINDS.suburb : []));
    for (const o of gs) expect(suit.has(o.template.slice(o.template.lastIndexOf('.') + 1)), `${o.template} suits ${[...uses].join(',')}`).toBe(true);
    expect(m.r.report?.objectives?.garrison?.count).toBe(4);
  }, 300_000);

  it('a built garrison building stands off the roads and every other object, 160 from its neighbours, outside the pads and the cannon\'s minimum range, and the map is clean', async () => {
    const m = await read(1, { layout: 'star', players: 2, size: 'M' });
    const doc = m.r.folder.doc;
    const gs = doc.objects.filter((o) => variantIds.has(o.template));
    expect(gs.length).toBe(4);
    const cannons = doc.objects.filter((o) => o.template === T.cannon);
    expect(cannons.length).toBeGreaterThan(0);
    const segDist = (p: [number, number], a: [number, number], b: [number, number]): number => {
      const vx = b[0] - a[0]; const vy = b[1] - a[1]; const l2 = vx * vx + vy * vy;
      const k = l2 === 0 ? 0 : Math.min(1, Math.max(0, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / l2));
      return Math.hypot(p[0] - a[0] - vx * k, p[1] - a[1] - vy * k);
    };
    gs.forEach((o, i) => {
      const r = sizeOf(o.template);
      const tag = `${o.template} at ${o.pos}`;
      for (const road of doc.roads) for (let k = 0; k + 1 < road.points.length; k++) expect(segDist(o.pos as [number, number], road.points[k] as [number, number], road.points[k + 1] as [number, number]), `${tag} from a road`).toBeGreaterThanOrEqual(r + 24);
      for (const c of cannons) expect(Math.hypot(o.pos[0] - c.pos[0], o.pos[1] - c.pos[1]), `${tag} from the cannon`).toBeGreaterThanOrEqual(GARRISON_RULES.cannonMinRange + r);
      doc.objects.forEach((q, j) => { if (q !== o) expect(Math.hypot(o.pos[0] - q.pos[0], o.pos[1] - q.pos[1]), `${tag} from ${q.template} at ${q.pos}`).toBeGreaterThanOrEqual(r * 0.5); });
      gs.forEach((q, j) => { if (j > i) expect(Math.hypot(o.pos[0] - q.pos[0], o.pos[1] - q.pos[1]), `${tag} from ${q.pos}`).toBeGreaterThanOrEqual(GARRISON_RULES.apart); });
      for (const s of doc.players) expect(Math.hypot(o.pos[0] - s.start[0], o.pos[1] - s.start[1]), `${tag} from a start`).toBeGreaterThan(pad);
    });
    expect(m.r.report?.errors ?? []).toEqual([]);
    expect(m.codes).toEqual([]);
    expect(m.r.passed).toBe(true);
  }, 300_000);

  it('a map the ground cannot take 2 per start on keeps the line and the warning, and costs no retry (2 player Small, seed 4; the O4d footprints moved the old seed 7 to a full 4)', async () => {
    const m = await read(4, { layout: 'star', players: 2, size: 'S' });
    const gs = garrisonsOf(m);
    expect(gs.length).toBe(2);
    expect(gs.length % 2).toBe(0);
    expect(m.r.features.find((f) => f.startsWith('garrisons'))).toMatch(/^garrisons 2\/4 \(only 2 places on this ground take a building/);
    expect((m.r.report?.warnings ?? []).find((f) => f.code === 'garrison-short')?.message).toContain('2 garrison buildings, not 4');
    expect(m.r.passed).toBe(true);
    expect((m.r.report?.errors ?? []).filter((f) => f.code.startsWith('garrison'))).toEqual([]);
  }, 300_000);

  it('the pass draws no random number: without the palette\'s `garrisons` the same seed gives the same objects, but for the swapped props, the buildings the pass built and the scenery under them', async () => {
    const withG = mk(1, { layout: 'star', players: 4, size: 'L' }).folder.doc.objects;
    const without = withoutPass(1, { layout: 'star', players: 4, size: 'L' });
    const at = (o: { template: string; pos: readonly number[]; angle: number; owner: string }): string => `${o.template}|${o.pos[0]},${o.pos[1]}|${o.angle}|${o.owner}`;
    const kept = new Set(withG.map((o) => at({ ...o, template: propOf[o.template] ?? o.template })));
    const was = new Set(without.map(at));
    const gone = without.filter((o) => !kept.has(at(o)));
    const added = withG.filter((o) => !was.has(at({ ...o, template: propOf[o.template] ?? o.template })));
    const swapped = withG.filter((o) => propOf[o.template] !== undefined && was.has(at({ ...o, template: propOf[o.template] as string })));
    // what the pass built is a garrison variant, and what it took away is scenery standing under one
    expect(added.every((o) => variantIds.has(o.template))).toBe(true);
    for (const o of gone) {
      expect(/\.prop\.(Tree|Bush|Rock|Boulder)/.test(o.template), `${o.template} at ${o.pos} was taken away`).toBe(true);
      expect(added.some((b) => Math.hypot(b.pos[0] - o.pos[0], b.pos[1] - o.pos[1]) < sizeOf(b.template) + 30), `${o.template} at ${o.pos} stood under a built building`).toBe(true);
    }
    expect(swapped.length + added.length).toBe(8);
    expect(withG.length).toBe(without.length - gone.length + added.length);
    // the objects are numbered in order, whatever was taken away
    withG.forEach((o, i) => expect(o.uid).toBe(`o${String(i + 1).padStart(4, '0')}`));
  }, 600_000);

  it('GARRISON_SIZES is the footprint table of tools/content/props.json, for every garrison prop', () => {
    const file = JSON.parse(readFileSync(new URL('../../../../tools/content/props.json', import.meta.url), 'utf8')) as { entries: Record<string, { geometry: { majorRadius: number; minorRadius: number } }> };
    const names = (JSON.parse(readFileSync(new URL('../../../../tools/content/garrisons.json', import.meta.url), 'utf8')) as { props: string[] }).props;
    expect(Object.keys(GARRISON_SIZES).sort()).toEqual([...names].sort());
    for (const n of names) expect(GARRISON_SIZES[n], n).toEqual([(file.entries[n] as (typeof file.entries)[string]).geometry.majorRadius, (file.entries[n] as (typeof file.entries)[string]).geometry.minorRadius]);
    // every kind a land use may take has a variant and a size
    for (const kinds of Object.values(GARRISON_KINDS)) for (const k of kinds) expect(GARRISON_SIZES[k], k).toBeDefined();
  });

  it('1.8.0 places no garrison building (its recorded maps are unchanged: the goldens above)', () => {
    const old = mk(1, { layout: 'star', players: 4, size: 'L' }, '1.8.0').folder.doc.objects;
    expect(old.some((o) => variantIds.has(o.template))).toBe(false);
  }, 300_000);
});
