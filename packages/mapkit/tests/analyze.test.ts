// The analyser (docs/plans/maps-2050.md 4.5, 4.6 criterion 3): each hard check has a map that fails it, named here. A check that cannot fail is not a check.
import { describe, expect, it } from 'vitest';
import { boundingCircleRadius } from '../../sim/src/spatial/geometry';
import { compile } from '../src';
import type { CompiledMap, MapSrcFolder } from '../src';
import { PASS_BLOCK } from '../src';
import { analyzeCompiled, legacyCompiledOf as compiledOf, legacyFolderOf as folderOf, host, palette } from './helpers';
import { fixtureContent } from '../cli/fixtureHost';

const codes = (r: ReturnType<typeof analyzeCompiled>): string[] => r.errors.map((e) => e.code);

/** The compiled map with the waypoints of one label removed, as if the generator had never made that path. */
function withoutPath(c: CompiledMap, label: string): CompiledMap {
  return { ...c, map: { ...c.map, waypoints: c.map.waypoints.filter((w) => !w.labels.includes(label)) } };
}

describe('analyze: a generated map passes', () => {
  it('seed 1 has no errors and no warnings, with the ruleset checks run', async () => {
    const r = analyzeCompiled(await compiledOf(1));
    expect(r.errors).toEqual([]);
    expect(r.warnings.map((w) => w.code).filter((c) => c !== 'contested-share')).toEqual([]);
    expect(r.skipped).toEqual([]);
    expect(r.perStart.length).toBe(2);
    expect(r.perStart[0]?.supplyDistances.length).toBe(10);
    expect(r.perStart[0]?.baseArea).toBeGreaterThan(0);
  });

  it('without a host the ruleset checks are named as skipped, not silently passed', async () => {
    expect(analyzeCompiled(await compiledOf(1), false).skipped).toEqual(['content', 'base-area']);
  });
});

describe('analyze: AI paths are required (mutation proof: delete a generated path)', () => {
  it('deleting the generated Center1 path fails the readiness check, naming it', async () => {
    const c = await compiledOf(1);
    expect(c.map.waypoints.some((w) => w.labels.includes('Center1'))).toBe(true);
    const r = analyzeCompiled(withoutPath(c, 'Center1'));
    const f = r.errors.find((e) => e.code === 'ai-path-missing');
    expect(f?.message).toContain('Center1');
    expect(f?.message).toContain('silently skip');
    // and only that path
    expect(r.errors.filter((e) => e.code === 'ai-path-missing').length).toBe(1);
  });

  it.each(['Center2', 'Flank1', 'Flank2', 'Backdoor1', 'Backdoor2'])('deleting %s fails the check too', async (label) => {
    const r = analyzeCompiled(withoutPath(await compiledOf(1), label));
    expect(r.errors.map((e) => e.message).join('\n')).toContain(`the AI path ${label} is missing`);
  });

  it('deleting the lane from the source (so the compiler cannot derive the path) fails the same check', async () => {
    const f = folderOf(1);
    const cut: MapSrcFolder = { ...f, doc: { ...f.doc, ai: { ...f.doc.ai, lanes: f.doc.ai.lanes.filter((l) => !(l.role === 'center' && l.target === 1)) } } };
    const r = analyzeCompiled(await compile(cut, { palette }));
    expect(r.errors.map((e) => e.message).join('\n')).toContain('the AI path Center1 is missing');
  });

  it('a path whose points cannot be joined is an error', async () => {
    const c = await compiledOf(1);
    // move the middle point of Flank1 onto the far side of a massif: the pathfinder cannot join it to its neighbours within 1.4 times the distance
    const wps = c.map.waypoints.map((w) => ({ ...w }));
    const flank = wps.filter((w) => w.labels.includes('Flank1'));
    const mid = flank[Math.floor(flank.length / 2)] as (typeof wps)[number];
    // the first cliff cell of the map (cliffs.png is north-first, one pixel per sample)
    const sx = c.map.grid.samplesX;
    let at: [number, number] | null = null;
    for (let row = 20; row < sx - 20 && at === null; row++) for (let col = 20; col < sx - 20 && at === null; col++) if (c.cliffs[row * sx + col] === 255) at = [(col - 30) * 10 + 5, (sx - 1 - row - 30) * 10 + 5];
    expect(at).not.toBeNull();
    mid.position = [(at as [number, number])[0], (at as [number, number])[1], 0];
    const r = analyzeCompiled({ ...c, map: { ...c.map, waypoints: wps } });
    expect(codes(r).some((k) => k === 'ai-path-unconnected' || k === 'ai-path-detour')).toBe(true);
  });

  it('a missing perimeter or CombatZone is an error', async () => {
    const c = await compiledOf(1);
    for (const name of ['InnerPerimeter2', 'OuterPerimeter1', 'CombatZone']) {
      const r = analyzeCompiled({ ...c, map: { ...c.map, areas: c.map.areas.filter((a) => a.name !== name) } });
      expect(r.errors.map((e) => e.message)).toContain(`${name} is missing`);
    }
  });

  it('a path that ends outside the enemy\'s OuterPerimeter is an error', async () => {
    const c = await compiledOf(1);
    const areas = c.map.areas.map((a) => (a.name === 'OuterPerimeter1' ? { ...a, points: [[0, 0], [60, 0], [60, 60]] as [number, number][] } : a));
    const r = analyzeCompiled({ ...c, map: { ...c.map, areas } });
    expect(codes(r)).toContain('ai-path-end');
  });
});

describe('analyze: connectivity and the pathfinder', () => {
  it('a wall across the only ways between the bases fails with unreachable', async () => {
    const f = folderOf(1);
    const wall: MapSrcFolder = { ...f, passability: f.passability.slice() };
    const cx = 260;
    // a band of forced-impassable cells across the whole map along the anti-diagonal between the starts
    for (let j = 0; j < 260; j++) for (let i = 0; i < 260; i++) if (Math.abs(i + j - 260) <= 2) wall.passability[j * cx + i] = PASS_BLOCK;
    const r = analyzeCompiled(await compile(wall, { palette }));
    expect(codes(r)).toContain('unreachable');
    expect(r.errors.find((e) => e.code === 'unreachable')?.message).toMatch(/start 1 cannot reach start 2/);
  });

  it('a start on blocked ground fails', async () => {
    const f = folderOf(1);
    const blocked: MapSrcFolder = { ...f, passability: f.passability.slice() };
    const [sx, sy] = f.doc.players[0]!.start;
    for (let dj = -3; dj <= 3; dj++) for (let di = -3; di <= 3; di++) blocked.passability[(sy / 10 + 30 + dj) * 260 + (sx / 10 + 30 + di)] = PASS_BLOCK;
    expect(codes(analyzeCompiled(await compile(blocked, { palette })))).toContain('start-blocked');
  });

  it('a supply site walled in fails with supply-unreachable', async () => {
    const f = folderOf(1);
    const walled: MapSrcFolder = { ...f, passability: f.passability.slice() };
    const [x, y] = f.doc.objects[0]!.pos;
    for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) if (Math.max(Math.abs(di), Math.abs(dj)) >= 5) walled.passability[(Math.floor(y / 10) + 30 + dj) * 260 + (Math.floor(x / 10) + 30 + di)] = PASS_BLOCK;
    const r = analyzeCompiled(await compile(walled, { palette }));
    expect(codes(r)).toContain('supply-unreachable');
  });

  it('a walled-in supply site marked waterLocked is skipped, and only that one: an unmarked one still errors', async () => {
    const f = folderOf(1);
    const walled: MapSrcFolder = { ...f, passability: f.passability.slice() };
    const [x, y] = f.doc.objects[0]!.pos;
    for (let dj = -6; dj <= 6; dj++) for (let di = -6; di <= 6; di++) if (Math.max(Math.abs(di), Math.abs(dj)) >= 5) walled.passability[(Math.floor(y / 10) + 30 + dj) * 260 + (Math.floor(x / 10) + 30 + di)] = PASS_BLOCK;
    const flagged = (uids: string[]): MapSrcFolder => ({ ...walled, doc: { ...walled.doc, objects: walled.doc.objects.map((o) => (uids.includes(o.uid) ? { ...o, waterLocked: true } : o)) } });
    const unmarked = analyzeCompiled(await compile(walled, { palette }));
    expect(unmarked.errors.filter((e) => e.code === 'supply-unreachable').length).toBeGreaterThan(0);
    const c = await compile(flagged([f.doc.objects[0]!.uid]), { palette });
    expect(c.waterLocked).toEqual([[x, y]]);
    expect(codes(analyzeCompiled(c))).not.toContain('supply-unreachable');
    // marking a different object leaves the walled one an error
    const other = f.doc.objects.find((o) => o.uid !== f.doc.objects[0]!.uid)!;
    expect(codes(analyzeCompiled(await compile(flagged([other.uid]), { palette })))).toContain('supply-unreachable');
  });

  it('a lopsided map (the second start moved toward the supplies) breaks the supply-distance bar', async () => {
    const f = folderOf(1);
    const skew: MapSrcFolder = { ...f, doc: { ...f.doc, players: [f.doc.players[0]!, { start: [f.doc.players[1]!.start[0] - 300, f.doc.players[1]!.start[1] - 300], team: null }] } };
    const r = analyzeCompiled(await compile(skew, { palette }));
    // with two starts the start-to-enemy distance is the same pair both ways, so the bar that bites is the supply distance
    expect(r.errors.map((e) => e.code)).toContain('supply-distance');
  });
});

describe('analyze: the AI base must fit (the build list is placed by the sim\'s own legality check)', () => {
  it('a tilted pad fails with base-fit, naming the structure and the start', async () => {
    const f = folderOf(1);
    const tilted: MapSrcFolder = { ...f, height: f.height.slice() };
    const [sx, sy] = f.doc.players[0]!.start;
    for (let j = -20; j <= 20; j++) for (let i = -20; i <= 20; i++) tilted.height[(sy / 10 + 30 + j) * 261 + (sx / 10 + 30 + i)] = (tilted.height[(sy / 10 + 30 + j) * 261 + (sx / 10 + 30 + i)] as number) + (i + 20) * 256 * 6;
    const r = analyzeCompiled(await compile(tilted, { palette }));
    const f1 = r.errors.find((e) => e.code === 'base-fit');
    expect(f1?.message).toMatch(/cannot be placed at start 1/);
  });

  it('a supply dock dropped on the build list\'s ground fails with base-fit', async () => {
    const f = folderOf(1);
    const [sx, sy] = f.doc.players[0]!.start;
    const crowded: MapSrcFolder = { ...f, doc: { ...f.doc, objects: [...f.doc.objects, { uid: 'ox', template: 'fx.SupplyDock', pos: [sx - 40, sy + 40], z: 0, angle: 0, owner: 'neutral', name: null }] } };
    expect(codes(analyzeCompiled(await compile(crowded, { palette })))).toContain('base-fit');
  });
});

describe('analyze: content roles are checked against the ruleset\'s components', () => {
  it('an object the ruleset does not have is an error', async () => {
    const f = folderOf(1);
    const bad: MapSrcFolder = { ...f, doc: { ...f.doc, objects: [...f.doc.objects, { uid: 'oy', template: 'fx.Nope', pos: [500, 500], z: 0, angle: 0, owner: 'neutral', name: null }] } };
    const r = analyzeCompiled(await compile(bad, { palette }));
    expect(r.errors.find((e) => e.code === 'content-unknown')?.message).toContain('fx.Nope');
  });

  it('a palette whose supply role names a template that is not a supply source fails', async () => {
    const c = await compiledOf(1);
    const r = analyze2({ ...palette, supply: { ...palette.supply, main: 'fx.Ranger' } }, c);
    expect(r.errors.map((e) => e.code)).toContain('content-role');
  });

  it('a palette whose objective template is not in the ruleset, or is not capturable, is an error (it was a warning until the ruleset defined the structures)', async () => {
    const c = await compiledOf(1);
    const named = (id: string): typeof palette => ({ ...palette, objectives: { cannon: id, droneTower: id, factory: id, solar: id } });
    const missing = analyze2(named('fx.NoSuchStructure'), c);
    expect(missing.errors.filter((e) => e.code === 'objective-content').map((e) => e.message)).toEqual(['the palette\'s objective template "fx.NoSuchStructure" is not in the ruleset']);
    const notCapturable = analyze2(named('fx.Ranger'), c);
    expect(notCapturable.errors.map((e) => e.code)).toContain('content-role');
    expect(notCapturable.errors.map((e) => e.code)).not.toContain('objective-content');
  });
});

import { analyze } from '../src';
function analyze2(p: typeof palette, c: CompiledMap): ReturnType<typeof analyze> {
  return analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: 4 }, { palette: p, host });
}

describe('analyze: budget', () => {
  it('more than 32 texture slots is an error and more than 12 a warning', async () => {
    const c = await compiledOf(1);
    const mk = (n: number): ReturnType<typeof analyze> => analyze({ map: c.map, heights: c.heights, cliffs: c.cliffs, logicHash: c.logicHash, textureCount: n }, { palette });
    expect(mk(33).errors.map((e) => e.code)).toContain('budget-textures');
    expect(mk(13).warnings.map((e) => e.code)).toContain('budget-textures');
    expect(mk(12).warnings.map((e) => e.code)).not.toContain('budget-textures');
  });
});

describe('palette: the build-list radius is measured from the AI plans, not guessed', () => {
  it('covers every plan\'s whole build list: the farthest structure from the command centre plus its footprint', () => {
    const content = fixtureContent();
    let widest = 0;
    for (const plan of content.skirmishAi.values()) {
      const cc = plan.buildList.find((b) => content.template(b.template)?.kinds.includes('commandCenter'));
      expect(cc, `plan ${plan.faction} has a command centre entry`).toBeDefined();
      for (const b of plan.buildList) {
        const t = content.template(b.template);
        expect(t, b.template).toBeDefined();
        const reach = Math.sqrt((b.pos.x - cc!.pos.x) ** 2 + (b.pos.y - cc!.pos.y) ** 2) + boundingCircleRadius(t!.geometry);
        widest = Math.max(widest, reach);
      }
    }
    expect(widest).toBeGreaterThan(100);
    expect(palette.starts.buildListRadius).toBeGreaterThanOrEqual(widest);
  });
});
